import express from 'express';
import cors from 'cors';
import sqlite3 from 'sqlite3';
import { open, Database } from 'sqlite';

const app = express();
const port = 3001;
app.use(cors());
app.use(express.json());

let db: Database<sqlite3.Database, sqlite3.Statement>;

// ─────────────────────────────────────────────────────────────
// SEED DATA
// Rich vaccine list:
//   - HepB series  (Strict chain: HepB-1 → HepB-2 → HepB-3)
//   - Penta series (Strict chain: Penta-1 → Penta-2 → Penta-3)
//   - OPV series   (Flexible: each dose independent but interval-gapped)
//   - MR series    (Strict: MR-1 → MR-2)
const SEED_VACCINES = `
INSERT OR IGNORE INTO vaccine_definitions
  (id, name, series_id, dose_order, min_age_days, max_age_days,
   max_interval_days, min_interval_days, priority,
   catch_up_eligible, dependency_type, notes)
VALUES
('bcg',       'BCG',        'bcg',   1,   0,   365,  365,  0,   'High',     1, 'Flexible', 'Birth dose.'),
('hepb1',    'HepB-1',     'hepb',  1,   0,   7,    7,    0,   'High',     1, 'Flexible', 'Birth dose.'),
('opv0',     'OPV-0',      'opv',   1,   0,   14,   14,   0,   'High',     1, 'Flexible', 'Birth dose.'),
('opv1',     'OPV-1',      'opv',   2,   42,  365,  14,   28,  'High',     1, 'Flexible', '6 weeks.'),
('opv2',     'OPV-2',      'opv',   3,   70,  365,  14,   28,  'High',     1, 'Flexible', '10 weeks.'),
('opv3',     'OPV-3',      'opv',   4,   98,  365,  14,   28,  'High',     1, 'Flexible', '14 weeks.'),
('hepb2',    'HepB-2',     'hepb',  2,   42,  180,  14,   28,  'High',     1, 'Strict',   '6 weeks.'),
('hepb3',    'HepB-3',     'hepb',  3,   180, 365,  30,   120, 'High',     1, 'Strict',   '6 months.'),
('penta1',   'Penta-1',    'penta', 1,   42,  365,  14,   0,   'High',     1, 'Flexible', '6 weeks.'),
('penta2',   'Penta-2',    'penta', 2,   70,  365,  14,   28,  'High',     1, 'Strict',   '10 weeks.'),
('penta3',   'Penta-3',    'penta', 3,   98,  365,  14,   28,  'High',     1, 'Strict',   '14 weeks.'),
('mr1',      'MR-1',       'mr',    1,   270, 730,  30,   0,   'High',     1, 'Flexible', '9 months.'),
('mr2',      'MR-2',       'mr',    2,   540, 1825, 60,   270, 'High',     1, 'Strict',   '18 months.')
`;

// ─────────────────────────────────────────────────────────────
// DB INIT
// ─────────────────────────────────────────────────────────────
async function initDB() {
  db = await open({ filename: 'vax_database.db', driver: sqlite3.Database });

  await db.exec(`
    PRAGMA journal_mode=WAL;

    CREATE TABLE IF NOT EXISTS children (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      dob TEXT NOT NULL,
      gender TEXT DEFAULT 'Unknown',
      guardian TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vaccine_definitions (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      series_id TEXT NOT NULL DEFAULT 'custom',
      dose_order INTEGER NOT NULL DEFAULT 1,
      min_age_days INTEGER NOT NULL DEFAULT 0,
      max_age_days INTEGER NOT NULL DEFAULT 30,
      max_interval_days INTEGER NOT NULL DEFAULT 14,
      min_interval_days INTEGER NOT NULL DEFAULT 0,
      priority TEXT DEFAULT 'High',
      catch_up_eligible INTEGER DEFAULT 1,
      dependency_type TEXT DEFAULT 'Strict',
      notes TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS child_vaccine_schedule (
      id TEXT PRIMARY KEY,
      child_id TEXT NOT NULL,
      vaccine_id TEXT REFERENCES vaccine_definitions(id),
      state TEXT NOT NULL DEFAULT 'SCHEDULED',
      calculated_start TEXT NOT NULL,
      calculated_end TEXT NOT NULL,
      original_start TEXT NOT NULL DEFAULT '',
      actual_date TEXT,
      drift_reason TEXT DEFAULT '',
      FOREIGN KEY(child_id) REFERENCES children(id)
    );

    CREATE INDEX IF NOT EXISTS idx_cvs_child ON child_vaccine_schedule(child_id);
  `);

  // Safe migrations
  const migrations = [
    `ALTER TABLE children ADD COLUMN gender TEXT DEFAULT 'Unknown'`,
    `ALTER TABLE children ADD COLUMN guardian TEXT DEFAULT ''`,
    `ALTER TABLE child_vaccine_schedule ADD COLUMN drift_reason TEXT DEFAULT ''`,
  ];
  for (const m of migrations) { try { await db.exec(m); } catch (_) {} }

  // Seed/Sync vaccines
  await db.exec(SEED_VACCINES);
  console.log('[DB] Vaccine definitions synced.');

  console.log('[DB] SQLite ready.');
}

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────
function addDays(dateStr: string, days: number): string {
  if (!dateStr || isNaN(days)) return dateStr;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().split('T')[0];
}

function daysDiff(a: string, b: string): number {
  const da = new Date(a);
  const db_ = new Date(b);
  if (isNaN(da.getTime()) || isNaN(db_.getTime())) return 0;
  return Math.round((db_.getTime() - da.getTime()) / 86400000);
}

async function buildScheduleForChild(childId: string, dobStr: string) {
  const defs = await db.all(
    'SELECT * FROM vaccine_definitions ORDER BY min_age_days ASC, dose_order ASC'
  );
  for (const def of defs) {
    const start = addDays(dobStr, def.min_age_days);
    const absoluteMaxDate = addDays(dobStr, def.max_age_days);
    let end = addDays(start, def.max_interval_days); // Dynamic window relative to start
    
    // Cap initial window end at absolute limit
    if (end > absoluteMaxDate) end = absoluteMaxDate;

    const schedId = `${childId}_${def.id}`;
    await db.run(
      `INSERT OR IGNORE INTO child_vaccine_schedule
         (id, child_id, vaccine_id, state, calculated_start, calculated_end, original_start, drift_reason)
       VALUES (?,?,?,'SCHEDULED',?,?,?,'')`,
      [schedId, childId, def.id, start, end, start]
    );
  }
}

async function cascadeReflow(childId: string) {
  const child = await db.get('SELECT dob FROM children WHERE id=?', [childId]);
  if (!child) return;

  const seriesIds: string[] = (await db.all(
    'SELECT DISTINCT d.series_id FROM child_vaccine_schedule s JOIN vaccine_definitions d ON s.vaccine_id=d.id WHERE s.child_id=?',
    [childId]
  )).map((r: any) => r.series_id);

  for (const seriesId of seriesIds) {
    const doses = await db.all(`
      SELECT s.*, d.min_interval_days, d.dose_order, d.name, d.dependency_type, d.max_age_days, d.min_age_days, d.max_interval_days
      FROM child_vaccine_schedule s
      JOIN vaccine_definitions d ON s.vaccine_id=d.id
      WHERE s.child_id=? AND d.series_id=?
      ORDER BY d.dose_order ASC
    `, [childId, seriesId]);

    let cumulativeDrift = 0;

    for (let i = 0; i < doses.length; i++) {
      const curr = doses[i];
      const absoluteMaxDate = addDays(child.dob, curr.max_age_days);

      // If already Given or manually Missed, we use its final state to determine drift for NEXT
      if (curr.state === 'GIVEN' || (curr.state === 'MISSED' && curr.drift_reason !== 'PERMANENTLY_MISSED_WINDOW_EXCEEDED')) {
        const anchorDate = curr.actual_date || curr.calculated_start;
        const idealStart = addDays(child.dob, curr.min_age_days);
        // drift = how much late this was actually given relative to its medical min_age
        // However, it's better to calculate drift relative to its own CALCULATED start
        // Actually, the user wants "add up the extra date".
        // Let's use the drift from the very first changed node and propagate.
        continue;
      }

      // First pending dose found
      let earliestPossible = addDays(curr.calculated_start, cumulativeDrift);

      // Enforce Interval from PREVIOUS
      if (i > 0) {
        const prev = doses[i - 1];
        const baseDate = prev.actual_date || prev.calculated_start;
        const gap = curr.min_interval_days || 0;
        const minNext = addDays(baseDate, gap);
        if (earliestPossible < minNext) {
          const extraShift = daysDiff(earliestPossible, minNext);
          cumulativeDrift += extraShift;
          earliestPossible = minNext;
        }
      }

      // Final legal check against DOB-based max_age
      if (earliestPossible > absoluteMaxDate) {
        await db.run(
          `UPDATE child_vaccine_schedule SET state='MISSED', drift_reason='PERMANENTLY_MISSED_WINDOW_EXCEEDED' WHERE id=?`,
          [curr.id]
        );
        curr.state = 'MISSED';
        if (curr.dependency_type === 'Strict') {
          await propagateMissed(childId, curr.vaccine_id);
        }
        continue;
      }

      // Apply cumulative drift and cap window
      let finalStart = earliestPossible;
      
      // SLIDING WINDOW LOGIC: Maintain the ideal window duration (max_interval_days) 
      // as the start date shifts, but never exceed the absolute medical deadline.
      let finalEnd = addDays(finalStart, curr.max_interval_days);

      // Hard medical deadline enforcement (Medical Cap)
      if (finalEnd > absoluteMaxDate) {
          finalEnd = absoluteMaxDate;
      }
      
      // If even the start moves past the medical deadline, it's effectively missed 
      // (This is also handled by the missed-window check at line 192).
      if (finalStart > absoluteMaxDate) {
          finalStart = absoluteMaxDate;
      }

      if (curr.calculated_start !== finalStart || curr.calculated_end !== finalEnd) {
        const shiftAmount = daysDiff(curr.calculated_start, finalStart);
        const reason = shiftAmount > 0 ? `Cascading Flow +${shiftAmount}d` : 'Medical Deadline Capped';
        
        console.log(`[Reflow] ${curr.id} | Start: ${curr.calculated_start}->${finalStart} | End: ${curr.calculated_end}->${finalEnd} | Reason: ${reason}`);

        await db.run(
          `UPDATE child_vaccine_schedule SET calculated_start=?, calculated_end=?, drift_reason=? WHERE id=?`,
          [finalStart, finalEnd, reason, curr.id]
        );
        curr.calculated_start = finalStart;
        curr.calculated_end = finalEnd;
      }
    }
  }
}

// Mark strict dependents as permanently missed
async function propagateMissed(childId: string, missedVaccineId: string) {
  const missedDef = await db.get(
    'SELECT series_id, dose_order, dependency_type FROM vaccine_definitions WHERE id=?',
    [missedVaccineId]
  );
  if (!missedDef) return;

  // Find all later doses in the same series with Strict dependency
  const dependents = await db.all(`
    SELECT s.id, d.dependency_type
    FROM child_vaccine_schedule s
    JOIN vaccine_definitions d ON s.vaccine_id=d.id
    WHERE s.child_id=? AND d.series_id=? AND d.dose_order > ? AND s.state != 'GIVEN'
  `, [childId, missedDef.series_id, missedDef.dose_order]);

  for (const dep of dependents) {
    if (dep.dependency_type === 'Strict') {
      await db.run(
        `UPDATE child_vaccine_schedule SET state='MISSED', drift_reason='DEPENDENCY_MISSED' WHERE id=?`,
        [dep.id]
      );
    }
    // Flexible dependents in same series remain SCHEDULED (will show as independent)
  }
}

async function getEnrichedSchedule(childId: string) {
  return await db.all(`
    SELECT s.*,
           d.name, d.min_interval_days, d.dose_order, d.series_id,
           d.min_age_days, d.max_age_days, d.max_interval_days,
           d.priority, d.catch_up_eligible, d.dependency_type, d.notes
    FROM child_vaccine_schedule s
    JOIN vaccine_definitions d ON s.vaccine_id = d.id
    WHERE s.child_id = ?
    ORDER BY d.min_age_days ASC, d.dose_order ASC
  `, [childId]);
}

// ─────────────────────────────────────────────────────────────
// CHILDREN ENDPOINTS
// ─────────────────────────────────────────────────────────────
app.get('/api/children', async (_req, res) => {
  try {
    res.json(await db.all('SELECT * FROM children ORDER BY created_at DESC'));
  } catch (e) { res.status(500).json({ error: (e as Error).message }); }
});

app.post('/api/children', async (req, res) => {
  try {
    const { id, name, dob, gender, guardian } = req.body;
    if (!id || !name || !dob) return res.status(400).json({ error: 'id, name, dob required' });
    await db.run('INSERT INTO children (id,name,dob,gender,guardian) VALUES (?,?,?,?,?)',
      [id, name, dob, gender || 'Unknown', guardian || '']);
    await buildScheduleForChild(id, dob);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: (e as Error).message }); }
});

app.put('/api/children/:id', async (req, res) => {
  try {
    const { name, dob, gender, guardian } = req.body;
    await db.run('UPDATE children SET name=?,dob=?,gender=?,guardian=? WHERE id=?',
      [name, dob, gender, guardian, req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: (e as Error).message }); }
});

app.delete('/api/children/:id', async (req, res) => {
  try {
    await db.run('DELETE FROM child_vaccine_schedule WHERE child_id=?', [req.params.id]);
    await db.run('DELETE FROM children WHERE id=?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: (e as Error).message }); }
});

// ─────────────────────────────────────────────────────────────
// VACCINE DEFINITIONS ENDPOINTS
// ─────────────────────────────────────────────────────────────
app.get('/api/vaccines', async (_req, res) => {
  try {
    res.json(await db.all('SELECT * FROM vaccine_definitions ORDER BY min_age_days ASC, dose_order ASC'));
  } catch (e) { res.status(500).json({ error: (e as Error).message }); }
});

app.post('/api/vaccines', async (req, res) => {
  try {
    const { id, name, series_id, dose_order, min_age_days, max_age_days, max_interval_days, min_interval_days, priority, catch_up_eligible, dependency_type, notes } = req.body;
    await db.run(
      `INSERT INTO vaccine_definitions (id,name,series_id,dose_order,min_age_days,max_age_days,max_interval_days,min_interval_days,priority,catch_up_eligible,dependency_type,notes)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, name, series_id || 'custom', dose_order || 1, min_age_days || 0, max_age_days || 30, max_interval_days || 14, min_interval_days || 0, priority || 'High', catch_up_eligible ?? 1, dependency_type || 'Strict', notes || '']
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: (e as Error).message }); }
});

app.put('/api/vaccines/:id', async (req, res) => {
  try {
    const { name, series_id, dose_order, min_age_days, max_age_days, max_interval_days, min_interval_days, priority, catch_up_eligible, dependency_type, notes } = req.body;
    await db.run(
      `UPDATE vaccine_definitions SET name=?,series_id=?,dose_order=?,min_age_days=?,max_age_days=?,max_interval_days=?,min_interval_days=?,priority=?,catch_up_eligible=?,dependency_type=?,notes=? WHERE id=?`,
      [name, series_id, dose_order, min_age_days, max_age_days, max_interval_days, min_interval_days, priority, catch_up_eligible, dependency_type, notes, req.params.id]
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: (e as Error).message }); }
});

app.delete('/api/vaccines/:id', async (req, res) => {
  try {
    await db.run('DELETE FROM child_vaccine_schedule WHERE vaccine_id=?', [req.params.id]);
    await db.run('DELETE FROM vaccine_definitions WHERE id=?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: (e as Error).message }); }
});

// ─────────────────────────────────────────────────────────────
// SCHEDULE ENDPOINTS
// ─────────────────────────────────────────────────────────────
app.get('/api/schedule/:childId', async (req, res) => {
  try {
    const child = await db.get('SELECT * FROM children WHERE id=?', [req.params.childId]);
    if (!child) return res.status(404).json({ error: 'Child not found' });
    await buildScheduleForChild(child.id, child.dob);
    res.json(await getEnrichedSchedule(child.id));
  } catch (e) { res.status(500).json({ error: (e as Error).message }); }
});

app.post('/api/record-action', async (req, res) => {
  try {
    const { childId, scheduleId, date, action } = req.body;
    await db.run('BEGIN TRANSACTION');

    if (action === 'GIVEN') {
      const node = await db.get('SELECT * FROM child_vaccine_schedule WHERE id=?', [scheduleId]);
      if (!node) return res.status(404).json({ error: 'Schedule node not found' });
      
      if (date < node.calculated_start) {
        return res.status(400).json({ error: `Too Early: Interval starts on ${node.calculated_start}. Try a later date.` });
      }
      if (date > node.calculated_end) {
        return res.status(400).json({ error: `Too Late: Window ended on ${node.calculated_end}. Please defer or mark as missed instead.` });
      }

      await db.run(
        `UPDATE child_vaccine_schedule SET state='GIVEN', actual_date=?, drift_reason='' WHERE id=?`,
        [date, scheduleId]
      );
    } else if (action === 'MISSED') {
      // Mark this dose manually missed
      await db.run(
        `UPDATE child_vaccine_schedule SET state='MISSED', drift_reason='MANUAL_MISSED' WHERE id=?`,
        [scheduleId]
      );
      // Propagate to strict dependents
      const row = await db.get('SELECT vaccine_id FROM child_vaccine_schedule WHERE id=?', [scheduleId]);
      if (row?.vaccine_id) await propagateMissed(childId, row.vaccine_id);
    } else if (action === 'DEFER') {
      const t = await db.get('SELECT * FROM child_vaccine_schedule WHERE id=?', [scheduleId]);
      if (t) {
        await db.run(
          `UPDATE child_vaccine_schedule SET calculated_start=?, calculated_end=?, drift_reason='Deferred +7d' WHERE id=?`,
          [addDays(t.calculated_start, 7), addDays(t.calculated_end, 7), scheduleId]
        );
      }
    }

    await cascadeReflow(childId);
    await db.run('COMMIT');
    console.log(`[Action] ${action} on ${scheduleId} for ${childId}. Reflow complete.`);
    res.json({ success: true, schedule: await getEnrichedSchedule(childId) });
  } catch (e) {
    console.error('[Action Error]', e);
    console.error('[Request Data]', req.body);
    await db.run('ROLLBACK').catch(() => {});
    res.status(500).json({ error: (e as Error).message, stack: (e as Error).stack });
  }
});

app.post('/api/reset-schedule', async (req, res) => {
  try {
    const { childId } = req.body;
    const child = await db.get('SELECT * FROM children WHERE id=?', [childId]);
    if (!child) return res.status(404).json({ error: 'Child not found' });
    await db.run('DELETE FROM child_vaccine_schedule WHERE child_id=?', [childId]);
    await buildScheduleForChild(childId, child.dob);
    res.json({ success: true, schedule: await getEnrichedSchedule(childId) });
  } catch (e) { res.status(500).json({ error: (e as Error).message }); }
});

// ─────────────────────────────────────────────────────────────
// BOOT
// ─────────────────────────────────────────────────────────────
initDB().then(() => {
  app.listen(port, () => console.log(`[WombTo18] API → http://localhost:${port}`));
});
