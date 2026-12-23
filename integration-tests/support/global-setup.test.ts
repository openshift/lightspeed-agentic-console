import type { FullConfig } from '@playwright/test';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { oc } from './fixtures';
import globalSetup from './global-setup';

const { stateFile } = vi.hoisted(() => ({
  stateFile: `${process.env.TMPDIR || '/tmp'}/agentic-console-controllers-${process.pid}.json`,
}));
vi.mock('./fixtures', () => ({ oc: vi.fn() }));
vi.mock('./constants', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./constants')>()),
  CONTROLLER_STATE_FILE: stateFile,
}));
vi.mock('@playwright/test', () => ({
  chromium: { launch: vi.fn().mockRejectedValue(new Error('Browser login reached')) },
}));
vi.mock('child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('child_process')>()),
  execFileSync: vi.fn().mockReturnValue('Bundle installed'),
}));

const classic = 'lightspeed-operator-controller-manager';
const agentic = 'lightspeed-agentic-operator-controller-manager';
const plugin = 'lightspeed-agentic-console-plugin';
const appServer = 'lightspeed-app-server';
const config = { projects: [{ use: { baseURL: 'https://console.example.com' } }] } as FullConfig;
const deployment = (name: string) => ({
  name,
  spec: {
    replicas: 1,
    selector: { matchLabels: { app: name } },
    template: {
      spec: {
        containers: [
          {
            name: 'manager',
            image: 'operator:original',
            args: ['--leader-elect', '--agentic-console-image=old'],
          },
          { name: 'sidecar', image: 'sidecar:original' },
        ],
      },
    },
  },
});
const csv = () => ({
  metadata: { name: 'lightspeed-operator.v2' },
  status: { phase: 'Succeeded' },
  spec: {
    install: {
      spec: { deployments: [deployment(classic), deployment(agentic), deployment('unrelated')] },
    },
  },
});
let installed: ReturnType<typeof csv>[];
let pluginReady: boolean;
let copied: { metadata: { name: string }; status: { reason: string } }[];
const mirrorURL = 'https://example.com/idms.yaml';
const mirrorSource = 'registry.redhat.io/openshift-lightspeed/test';
const mirrorTarget = 'quay.io/test/operator';

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('KUBECONFIG_PATH', '/test/kubeconfig');
  vi.stubEnv('CONSOLE_IMAGE', 'console:pr');
  vi.stubEnv('BUNDLE_IMAGE', 'bundle:test');
  vi.stubEnv('IMAGE_DIGEST_MIRROR_SET_URL', mirrorURL);
  vi.stubEnv('CI', 'true');
  installed = [csv()];
  copied = [];
  pluginReady = true;
  vi.mocked(oc).mockImplementation((args) => {
    if (args[0] === 'apply' && args[2] === mirrorURL) {
      return JSON.stringify({
        spec: { imageDigestMirrors: [{ source: mirrorSource, mirrors: [mirrorTarget] }] },
      });
    }
    if (args[1] === 'machineconfigpools') {
      return JSON.stringify({
        items: [
          {
            metadata: { name: 'worker' },
            spec: { configuration: { name: 'rendered-worker' } },
            status: {
              configuration: { name: 'rendered-worker' },
              machineCount: 1,
              updatedMachineCount: 1,
              readyMachineCount: 1,
              unavailableMachineCount: 0,
              conditions: [
                { type: 'Updated', status: 'True' },
                { type: 'Degraded', status: 'False' },
              ],
            },
          },
        ],
      });
    }
    if (args[1] === 'machineconfig') {
      return JSON.stringify({
        spec: {
          config: {
            storage: {
              files: [
                {
                  path: '/etc/containers/registries.conf',
                  contents: {
                    source: `data:;base64,${Buffer.from(`"${mirrorSource}"\n"${mirrorTarget}"`).toString('base64')}`,
                  },
                },
              ],
            },
          },
        },
      });
    }
    if (args[0] !== 'get') {
      return '';
    }
    if (args[1] === 'clusterversion') {
      return JSON.stringify({ status: { history: [{ state: 'Completed', version: '5.0.0' }] } });
    }
    if (args[1] === 'csv') {
      if (args[2] === 'lightspeed-operator.v2') {
        return JSON.stringify(installed[0]);
      }
      const items = [...copied, ...installed];
      installed = [csv()]; // Operator SDK makes the CSV available on the next lookup
      return JSON.stringify({ items });
    }
    if (args[1] === 'deployment' && args[2] === appServer) {
      return JSON.stringify({
        metadata: { generation: 2 },
        spec: { replicas: 1 },
        status: {
          observedGeneration: 2,
          replicas: 1,
          updatedReplicas: 1,
          readyReplicas: 1,
          availableReplicas: 1,
        },
      });
    }
    if (args[1] === 'deployment' && args[2] === plugin) {
      return JSON.stringify({
        metadata: { generation: 3 },
        spec: { replicas: 1, template: { spec: { containers: [{ image: 'console:pr' }] } } },
        status: {
          observedGeneration: 3,
          replicas: pluginReady ? 1 : 2,
          updatedReplicas: 1,
          readyReplicas: 1,
          availableReplicas: 1,
        },
      });
    }
    if (args[1] === 'deployment') {
      return JSON.stringify({ spec: { replicas: 0 }, status: { replicas: 0 } });
    }
    if (args[1] === 'pods') {
      return JSON.stringify({
        items: [],
      });
    }
    if (args[1] === 'consoles.operator.openshift.io') {
      return JSON.stringify({ spec: { plugins: [plugin] } });
    }
    return JSON.stringify({ metadata: { name: args[2] } });
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  fs.rmSync(stateFile, { force: true });
});

const patches = () =>
  vi
    .mocked(oc)
    .mock.calls.filter(([args]) => args[0] === 'patch' && args[1] === 'csv')
    .map(([args]) => JSON.parse(args[args.indexOf('-p') + 1]));

describe('global cluster setup', () => {
  it('reuses an installed bundle and preserves existing configuration and credentials', async () => {
    await expect(globalSetup(config)).rejects.toThrow('Browser login reached');
    expect(execFileSync).not.toHaveBeenCalled();
    expect(oc).not.toHaveBeenCalledWith(['create', 'namespace', 'openshift-lightspeed']);
    expect(oc).toHaveBeenCalledWith(expect.arrayContaining(['get', 'olsconfig', 'cluster']));
    expect(oc).not.toHaveBeenCalledWith(expect.arrayContaining(['create', 'secret']));
    expect(oc).not.toHaveBeenCalledWith(expect.arrayContaining(['create', '-f']));
    expect(patches()).toHaveLength(2);
  });

  it('installs the bundle with a restricted registry pod when no CSV exists', async () => {
    installed = [];
    await expect(globalSetup(config)).rejects.toThrow('Browser login reached');
    expect(execFileSync).toHaveBeenCalledWith(
      'operator-sdk',
      expect.arrayContaining([
        'run',
        'bundle',
        '--security-context-config=restricted',
        'bundle:test',
        '--kubeconfig',
        '/test/kubeconfig',
      ]),
      expect.objectContaining({ timeout: expect.any(Number) }),
    );
    expect(oc).not.toHaveBeenCalledWith(expect.arrayContaining(['label', 'namespace']));
  });

  it('ignores CSVs copied from operators installed in all namespaces', async () => {
    installed = [];
    copied = [
      { metadata: { name: 'cluster-observability-operator.v1' }, status: { reason: 'Copied' } },
    ];
    await expect(globalSetup(config)).rejects.toThrow('Browser login reached');
    expect(execFileSync).toHaveBeenCalledWith('operator-sdk', expect.anything(), expect.anything());
  });

  it('applies mirrors in CI before bundle installation and uses the public bundle fallback', async () => {
    installed = [];
    vi.stubEnv('BUNDLE_IMAGE', '');
    await expect(globalSetup(config)).rejects.toThrow('Browser login reached');
    expect(oc).toHaveBeenCalledWith(['apply', '-f', mirrorURL, '-o', 'json']);
    const applyIndex = vi.mocked(oc).mock.calls.findIndex(([args]) => args[0] === 'apply');
    expect(vi.mocked(oc).mock.invocationCallOrder[applyIndex]).toBeLessThan(
      vi.mocked(execFileSync).mock.invocationCallOrder[0],
    );
    expect(execFileSync).toHaveBeenCalledWith(
      'operator-sdk',
      expect.arrayContaining(['quay.io/openshift-lightspeed/lightspeed-operator-bundle:latest']),
      expect.anything(),
    );
  });

  it('skips mirrors and controller isolation outside CI', async () => {
    vi.stubEnv('CI', '');
    vi.stubEnv('IMAGE_DIGEST_MIRROR_SET_URL', '');
    await expect(globalSetup(config)).rejects.toThrow('Browser login reached');
    expect(oc).not.toHaveBeenCalledWith(expect.arrayContaining(['apply']));
    expect(patches()).toHaveLength(1);
    expect(fs.existsSync(stateFile)).toBe(false);
  });

  it('patches the classic manager image and isolates only the two controllers', async () => {
    const original = csv();
    await expect(globalSetup(config)).rejects.toThrow('Browser login reached');
    const expected = structuredClone(original.spec.install.spec.deployments);
    expected[0].spec.template.spec.containers[0].args = [
      '--leader-elect',
      '--agentic-console-image=console:pr',
    ];
    expect(patches()).toHaveLength(2);
    expect(patches()[0].spec.install.spec.deployments).toEqual(expected);
    expected[0].spec.replicas = 0;
    expected[1].spec.replicas = 0;
    expect(patches()[1].spec.install.spec.deployments).toEqual(expected);
    expect(JSON.parse(fs.readFileSync(stateFile, 'utf-8'))).toEqual({
      csv: 'lightspeed-operator.v2',
      replicas: { [classic]: 1, [agentic]: 1 },
    });
  });

  it('creates missing namespace, placeholder credentials and configuration during installation', async () => {
    installed = [];
    const defaultOc = vi.mocked(oc).getMockImplementation()!;
    let manifest: Record<string, unknown> | undefined;
    let manifestFile = '';
    let namespaceExists = false;
    vi.mocked(oc).mockImplementation((args) => {
      if (args[0] === 'create' && args[1] === 'namespace') {
        namespaceExists = true;
      }
      if (args[0] === 'get' && args[1] === 'namespace') {
        return namespaceExists ? 'namespace/openshift-lightspeed' : '';
      }
      if (args[0] === 'get' && ['secret', 'olsconfig'].includes(args[1])) {
        return '';
      }
      if (args[0] === 'create' && args[1] === '-f') {
        manifestFile = args[2];
        manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf-8'));
      }
      return defaultOc(args);
    });
    await expect(globalSetup(config)).rejects.toThrow('Browser login reached');
    expect(oc).toHaveBeenCalledWith(['create', 'namespace', 'openshift-lightspeed']);
    expect(oc).toHaveBeenCalledWith(
      expect.arrayContaining(['create', 'secret', 'generic', 'console-e2e-provider']),
    );
    expect(manifest).toMatchObject({
      kind: 'OLSConfig',
      metadata: { name: 'cluster' },
      spec: { ols: { byokRAGOnly: true, defaultProvider: 'console-e2e' } },
    });
    expect(fs.existsSync(manifestFile)).toBe(false);
  });

  it('rejects a classic-only bundle instead of installing over it', async () => {
    installed[0].spec.install.spec.deployments = [deployment(classic)];
    await expect(globalSetup(config)).rejects.toThrow(
      'Expected exactly one succeeded v2 CSV with both controllers',
    );
    expect(execFileSync).not.toHaveBeenCalled();
  });

  it('refuses browser login when an old ready plugin replica remains', async () => {
    vi.useFakeTimers();
    pluginReady = false;
    const result = globalSetup(config).catch((error: Error) => error);
    await vi.runAllTimersAsync();
    expect(await result).toEqual(
      expect.objectContaining({
        message: expect.stringContaining('Console plugin did not become ready'),
      }),
    );
    expect(patches()).toHaveLength(1);
  });
});
