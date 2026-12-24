import * as fs from 'fs';

import { CONTROLLER_STATE_FILE, OLS_NAMESPACE } from './constants';
import { gatherClusterArtifacts, oc } from './fixtures';

// Undo the controller isolation performed by global setup, if any
const restoreControllers = () => {
  if (!fs.existsSync(CONTROLLER_STATE_FILE)) {
    return;
  }
  const state: { csv: string; replicas: Record<string, number> } = JSON.parse(
    fs.readFileSync(CONTROLLER_STATE_FILE, 'utf-8'),
  );
  try {
    const csv = JSON.parse(oc(['get', 'csv', state.csv, '-n', OLS_NAMESPACE, '-o', 'json']));
    const deployments: { name: string; spec: { replicas?: number } }[] =
      csv.spec.install.spec.deployments;
    deployments.forEach((entry) => {
      if (entry.name in state.replicas) {
        entry.spec.replicas = state.replicas[entry.name];
      }
    });
    oc([
      'patch',
      'csv',
      state.csv,
      '-n',
      OLS_NAMESPACE,
      '--type=merge',
      '-p',
      JSON.stringify({ spec: { install: { spec: { deployments } } } }),
    ]);
    fs.rmSync(CONTROLLER_STATE_FILE);
    console.log('Restored controller replicas');
  } catch (e: unknown) {
    console.error(`Failed to restore controller replicas from ${CONTROLLER_STATE_FILE}: ${e}`);
  }
};

const globalTeardown = async () => {
  if (process.env.SKIP_OLS_SETUP) {
    console.log('Skip OLS teardown because SKIP_OLS_SETUP is true');
    return;
  }

  const username = process.env.LOGIN_USERNAME || 'kubeadmin';

  console.log('Gathering cluster artifacts...');
  gatherClusterArtifacts();

  restoreControllers();

  try {
    oc(['adm', 'policy', 'remove-cluster-role-from-user', 'cluster-admin', username]);
  } catch {
    // Ignore errors during cleanup
  }

  console.log('OLS cleanup complete');
};

export default globalTeardown;
