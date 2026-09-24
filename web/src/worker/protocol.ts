import type { Frame } from '../transport/frame';
import type { OperatorInput, QueryKind, SessionInfo } from '../transport/types';

export type ToWorker =
  | { type: 'start'; scenarioUrl: string; seed: bigint; requestId: number }
  | { type: 'input'; input: OperatorInput }
  | { type: 'seek'; tick: number; requestId: number }
  | { type: 'rate'; ticksPerSecond: number }
  | { type: 'query'; kind: QueryKind; id: number; requestId: number };

export type FromWorker =
  | { type: 'started'; requestId: number; session: SessionInfo }
  | { type: 'frame'; frame: Frame }
  | { type: 'seeked'; requestId: number }
  | { type: 'queryResult'; requestId: number; result: unknown }
  | { type: 'error'; requestId?: number; message: string };
