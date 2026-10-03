import type { Frame } from '../transport/frame';
import type { ExerciseInput, LoadStage, OperatorInput, QueryKind, RecordedInput, SessionInfo, SimEvent } from '../transport/types';
import type { WorkerOptions } from '../transport/workerOptions';

export type ToWorker =
  | { type: 'start'; scenarioUrl: string; seed: bigint; requestId: number; options: WorkerOptions; inputs?: RecordedInput[] }
  | { type: 'input'; input: OperatorInput; requestId: number }
  | { type: 'exercise'; exercise: ExerciseInput; requestId: number }
  | { type: 'seek'; tick: number; requestId: number }
  | { type: 'rate'; ticksPerSecond: number }
  | { type: 'layers'; comms: boolean; truth: boolean }
  | { type: 'query'; kind: QueryKind; id: number; requestId: number }
  /** The page was hidden or shown again: the look-ahead waits while it is hidden. */
  | { type: 'hidden'; hidden: boolean };

export type FromWorker =
  | { type: 'progress'; requestId: number; stage: LoadStage }
  | { type: 'started'; requestId: number; session: SessionInfo }
  | { type: 'frame'; frame: Frame }
  | { type: 'seeked'; requestId: number }
  | { type: 'inputScheduled'; requestId: number; tick: number }
  | { type: 'eventsReset'; events: SimEvent[]; tick: number }
  | { type: 'queryResult'; requestId: number; result: unknown }
  | { type: 'error'; requestId?: number; message: string }
  /** Not fatal: the session goes on. */
  | { type: 'notice'; message: string };
