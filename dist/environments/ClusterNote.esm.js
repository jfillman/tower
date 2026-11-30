import { jsx } from 'react/jsx-runtime';
import { unregisteredClusterNote, useRegisteredClusters } from './registeredClusters.esm.js';
import { Hint } from '../ui/index.esm.js';

function useClusterNote(cluster, enabled = true) {
  return unregisteredClusterNote(useRegisteredClusters(enabled && Boolean(cluster)), cluster);
}
function ClusterNote({ cluster }) {
  const note = useClusterNote(cluster);
  return note ? /* @__PURE__ */ jsx(Hint, { role: "note", "data-testid": "cluster-unregistered", children: note }) : null;
}

export { ClusterNote, useClusterNote };
//# sourceMappingURL=ClusterNote.esm.js.map
