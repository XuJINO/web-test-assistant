import { WorkspaceView } from './WorkspaceView';
import { useWorkspace } from './useWorkspace';

export function App() {
  const state = useWorkspace();
  return <WorkspaceView state={state} />;
}
