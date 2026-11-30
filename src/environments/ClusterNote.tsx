import { unregisteredClusterNote, useRegisteredClusters } from './registeredClusters';
import { Hint } from '../ui';

/** The note for an environment on a cluster the registry does not list; renders nothing otherwise (M-5). */
export function useClusterNote(cluster: string | undefined, enabled = true): string | undefined {
  return unregisteredClusterNote(useRegisteredClusters(enabled && Boolean(cluster)), cluster);
}

export function ClusterNote({ cluster }: { cluster: string | undefined }) {
  const note = useClusterNote(cluster);
  return note ? <Hint role="note" data-testid="cluster-unregistered">{note}</Hint> : null;
}
