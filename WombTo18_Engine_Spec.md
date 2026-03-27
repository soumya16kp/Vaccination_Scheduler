# WombTo18 Dynamic Vaccine Schedule Recalculation Engine (Technical System Documentation)

## 1. System Architecture
The WombTo18 Engine is a deterministic, event-driven computing system designed to maintain vaccine schedule integrity across an 18-year timeline. It operates as a reactive state machine where individual dose events trigger recursive graph recalculations.

```mermaid
graph TD
    subgraph Event Layer
        E1[Child Registration]
        E2[Dose Administration]
        E3[Missed Deadline]
        E4[Manual Override]
    end

    subgraph Core Engine
        EDM[Event Detection Module]
        RE[Rule Engine - 6 Rules]
        SM[State Machine Layer]
        DGM[Dependency Graph Model]
    end

    subgraph Persistence Layer
        VDR[Vaccine Data Repository - Constraints]
        PL[Persistence Layer - PostgreSQL]
    end

    subgraph Output Layer
        RE_OUT[Reminder Engine]
        API[Dashboard API]
    end

    E1 & E2 & E3 & E4 --> EDM
    EDM --> RE
    RE <--> DGM
    DGM <--> SM
    SM --> PL
    PL <--> VDR
    PL --> RE_OUT
    PL --> API
```

### Key Components:
- **Vaccine Data Repository**: Stores static constraints (Min intervals, age windows).
- **Event Detection Module**: Monitors system clock and user input for trigger events.
- **Rule Engine**: Validates every state transition against the 6-rule system.
- **Dependency Graph Model**: Represents the schedule as a Directed Acyclic Graph (DAG) for cascade propagation.
- **State Machine**: Enforces valid lifecycle transitions for each vaccine node.

---

## 2. Dependency Graph Model
The schedule is modeled as a set of nodes $V$ (Vaccine Doses) and edges $E$ (Dependencies).

### Node Attributes:
- `windowStart`: Minimum age for the dose (e.g., 6 weeks).
- `windowEnd`: Ideal maximum age for the dose (e.g., 8 weeks).
- `catchupMax`: Maximum age beyond which the dose is skipped/expired (e.g., 5 years).
- `minInterval`: Forced cooldown after the previous dose in the series (e.g., 4 weeks).
- `state`: Current node status in the state machine.

### Cascading Recalculation:
When a node $v_i$ is updated (e.g., administered at day $T_{given}$):
1. The engine identifies all successor nodes $v_{i+1}, v_{i+2}, \dots$.
2. For each successor, $windowStart_{new} = \max(windowStart_{static}, T_{given} + minInterval)$.
3. If $windowStart_{new} > catchupMax$, the node transition to `EXPIRED`.
4. The update propagates through the graph until stability is reached.

---

## 3. Rule Engine Execution Flow (6-Rule System)
The engine executes a single-pass cascade using these prioritized rules:

1. **Rule 1: Age Check (Hard Constraint)** - If current age < `windowStart`, state is `SCHEDULED`.
2. **Rule 2: Dependency Check** - If predecessor is not `GIVEN`, successor cannot be `GIVEN`.
3. **Rule 3: Interval Enforcement** - If `currentTime - lastDoseDate < minInterval`, move `windowStart` forward.
4. **Rule 4: Catch-up Logic** - If `currentTime > windowEnd` but `< catchupMax`, state $\to$ `CATCHUP`.
5. **Rule 5: Expiration Check** - If `currentTime > catchupMax`, state $\to$ `EXPIRED`.
6. **Rule 6: Multi-tenant Priority** - School/Parent overrides modify `windowEnd` but never `windowStart` or `minInterval`.

### Execution Logic:
1. **Input**: Event $(DoseID, EventType, Timestamp)$.
2. **Processing**: Load Graph $\to$ Apply Rules $\to$ Resolve Conflicts (Rule 1 > Rule 6) $\to$ Propagate.
3. **Output**: Updated Graph State with $O(1)$ lookup for next due dates.

---

## 4. State Machine Definition
Each vaccine dose exists in exactly one state. Transitions are deterministic.

```mermaid
stateDiagram-v2
    [*] --> Scheduled
    Scheduled --> Given: Administered within Window
    Scheduled --> Catchup: windowEnd passed
    Scheduled --> Missed: windowEnd passed + no action
    Catchup --> Given: Administered late
    Catchup --> Expired: catchupMax exceeded
    Missed --> Catchup: Parent/School re-engages
    Missed --> Expired: catchupMax exceeded
    Given --> [*]
    Expired --> [*]
    Scheduled --> Skipped: Medical/Manual Override
    Skipped --> [*]
```

---

## 5. Data Structure & Schema Definition (Supabase Integrated)

### Database Schema (PostgreSQL/Supabase)
The engine utilizes a normalized relational model for historical tracking and a denormalized state for fast lookups.

```sql
CREATE TABLE vaccine_definitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id TEXT,
  dose_order INT,
  dependencies TEXT[]
);

CREATE TABLE child_vaccine_schedule (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  child_id UUID REFERENCES child_profiles(id),
  state TEXT,
  calculated_start DATE,
  calculated_end DATE
);
```

## 6. Frontend Reflow & Visualization
To ensure "Working" transparency, the frontend implements a **Reflow Pattern**:
1. **Dynamic Layout**: Using `framer-motion`'s `layout` prop to animate position changes during cascade updates.
2. **Thin UI**: A minimalist sidebar-ready pipeline that emphasizes the current "Top of Mind" vaccine.
3. **Optimistic Updates**: Immediate UI reflow on event trigger, followed by Supabase background synchronization.

### Thin Component Architecture:
```tsx
const WombTo18ThinEngine = ({ childId }) => {
  // 1. Fetch from Supabase
  // 2. Local State Management (Reflow Cache)
  // 3. Recursive Cascade Propagation
  // 4. Framer-Motion Animated List
}
```


### Serialized Graph Event (Sample JSON)
```json
{
  "eventId": "evt_9921",
  "type": "DOSE_ADMINISTRATION",
  "payload": {
    "childId": "child_001",
    "doseId": "vacc_hepb_1",
    "administeredAt": "2025-03-25T10:00:00Z"
  },
  "propagation": "CASCADE_FORWARD"
}
```
