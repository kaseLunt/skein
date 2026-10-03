import { useRadio } from '../state/radio';
import { type Lens, useStore } from '../state/store';
import type { DroneView, RadioReport, StationDroneInfo } from '../transport/types';
import { CardActions, CardHead, CardSection, Facts } from './Card';
import { ageClock } from './labels';
import { FIGURE_HZ } from './rates';
import { useSampled } from './useSampled';

/** A missing View-as answer stays empty; it never falls back to station knowledge. */
export function radioCardData(lens: Lens, id: number, tick: number, station: StationDroneInfo | null, own: DroneView | undefined) {
    const data = lens === 'view' ? own?.id === id && own.tick <= tick ? own : null : station?.id === id && station.tick <= tick ? station : null;
    return { report: data?.radio, heard: data?.heard_station ?? null, deaf: data?.deaf ?? false };
}
export function radioFacts(report: RadioReport | null | undefined, heard: number | null, tick: number, hz: number, deaf: boolean) {
    return [
        { label: 'Station last heard', value: heard === null ? 'Never' : `${ageClock((tick - heard) / hz)} ago` },
        { label: 'Noise + interference', value: report?.noise_dbm === null || report?.noise_dbm === undefined ? 'Not measured' : `${report.noise_dbm} dBm` },
        { label: 'Classification', value: report?.jammed ? 'JAMMED' : deaf ? 'DEAF' : 'No degradation reported' },
        { label: 'Neighbors heard', value: String(report?.neighbors.length ?? 0) },
    ];
}
export function RadioFacts({ id }: {
    id: number;
}) {
    const station = useRadio((s) => s.stationDrone), lens = useStore((s) => s.lens), own = useStore((s) => s.viewResult), hz = useStore((s) => s.session?.tickHz ?? 10);
    const tick = useSampled(() => useStore.getState().curr?.tick ?? 0, FIGURE_HZ, Object.is, own ?? station);
    const { report, heard, deaf } = radioCardData(lens, id, tick, station, own?.view);
    return <CardSection title="Radio">
      <Facts facts={radioFacts(report, heard, tick, hz, deaf)}/>
      {!!report?.neighbors.length && <details className="radio-neighbors">
        <summary>{lens === 'view' ? 'Own neighbors' : 'Reported neighbors'}</summary>
        <table><thead><tr><th>Node</th><th>Received</th><th>Last heard</th></tr></thead>
          <tbody>{report.neighbors.map((neighbor) => <tr key={neighbor.node}>
            <td>{neighbor.node === 0 ? 'Station' : `D${neighbor.node}`}</td>
            <td>{neighbor.received_dbm.toFixed(1)} dBm</td>
            <td>{ageClock((tick - neighbor.heard_tick) / hz)} ago</td>
          </tr>)}</tbody>
        </table>
      </details>}
    </CardSection>;
}
/** A silent drone's card never touches its live decision record. */
export function SilentDroneCard({ id, info }: {
    id: number;
    info: StationDroneInfo | null;
}) {
    const tick = useStore((s) => s.curr?.tick ?? 0), hz = useStore((s) => s.session?.tickHz ?? 10);
    return <>
    <CardHead glyph={null} name={`D${id}`} eyebrow="DRONE" fresh={info ? `last ${ageClock((tick - info.reported_tick) / hz)}` : 'Awaiting station report'}/>
    <p className="card-summary" data-testid="silent-banner">Out of contact · as last heard at the station</p>
    {info && <Facts facts={[{ label: 'Activity', value: info.activity }, { label: 'Position', value: `E ${info.picture_pos.e.toFixed(0)} · N ${info.picture_pos.n.toFixed(0)} m` }, { label: 'Held', value: info.held ? `D${info.held.slot.track.origin}·#${info.held.slot.track.seq}` : 'None' }, { label: 'Report age', value: ageClock((tick - info.reported_tick) / hz) }]}/>}
    <RadioFacts id={id}/>
    <CardActions><button className="btn quiet" onClick={() => useStore.getState().setLens('view')}>View as D{id}</button><button className="btn quiet" onClick={() => useStore.getState().toggleFootprint()}>Footprint</button></CardActions>
  </>;
}
