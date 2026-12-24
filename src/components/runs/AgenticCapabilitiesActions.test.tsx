// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  k8sCreate,
  k8sPatch,
  useAccessReview,
  useK8sWatchResource,
} from '@openshift-console/dynamic-plugin-sdk';
import { useAgenticCapabilities } from '../../hooks/useAgenticCapabilities';
import { AgenticOLSConfig } from '../../models/agenticrun';
import AgenticCapabilitiesActions from './AgenticCapabilitiesActions';
import AgenticCapabilitiesAlert from './AgenticCapabilitiesAlert';
import {
  fireEvent,
  renderWithProviders,
  screen,
  waitFor,
  watchResult,
  within,
} from '../../test-render';

const config = (suspended: boolean): AgenticOLSConfig => ({
  apiVersion: 'agentic.openshift.io/v1alpha1',
  kind: 'AgenticOLSConfig',
  metadata: { name: 'cluster' },
  spec: { suspended },
});

const watch = vi.mocked(useK8sWatchResource);
const access = vi.mocked(useAccessReview);
const patch = vi.mocked(k8sPatch);
const create = vi.mocked(k8sCreate);

// Mirrors how RunListPage places the actions in the header and the alert below it
const Harness = () => {
  const capabilities = useAgenticCapabilities();
  return (
    <>
      {capabilities.hasAlert && <AgenticCapabilitiesAlert capabilities={capabilities} />}
      <AgenticCapabilitiesActions capabilities={capabilities} />
    </>
  );
};

const disableButton = () => screen.getByRole('button', { name: 'Disable agentic runs' });
const queryToggleButton = () => screen.queryByRole('button', { name: /agentic runs$/ });
const enableButton = () => screen.getByRole('button', { name: 'Enable agentic runs' });
const confirmDisable = () =>
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Disable agentic runs' }),
  );

beforeEach(() => {
  access.mockReturnValue([true, false]);
  patch.mockResolvedValue({});
  create.mockResolvedValue({});
});

afterEach(() => {
  vi.clearAllMocks();
});

const notFound = { code: 404 };

describe('AgenticCapabilitiesActions', () => {
  test('offers to disable when the config is not suspended', () => {
    watch.mockReturnValue(watchResult(config(false), true));
    renderWithProviders(<Harness />);
    expect(disableButton()).toBeEnabled();
    expect(disableButton()).toHaveClass('pf-m-danger');
    expect(screen.queryByRole('button', { name: 'Enable agentic runs' })).not.toBeInTheDocument();
  });

  test('offers to enable when the config is suspended', () => {
    watch.mockReturnValue(watchResult(config(true), true));
    renderWithProviders(<Harness />);
    expect(enableButton()).toBeEnabled();
    expect(enableButton()).toHaveClass('pf-m-primary');
    expect(screen.queryByRole('button', { name: 'Disable agentic runs' })).not.toBeInTheDocument();
  });

  test('offers to disable when no config exists yet', () => {
    watch.mockReturnValue(watchResult<AgenticOLSConfig>(undefined, false, notFound));
    renderWithProviders(<Harness />);
    expect(disableButton()).toBeEnabled();
  });

  test('hides the button while the config is still loading', () => {
    watch.mockReturnValue(watchResult<AgenticOLSConfig>(undefined, false));
    renderWithProviders(<Harness />);
    expect(queryToggleButton()).not.toBeInTheDocument();
  });

  test('hides the button while the permission check is still loading', () => {
    watch.mockReturnValue(watchResult(config(false), true));
    access.mockReturnValue([true, true]);
    renderWithProviders(<Harness />);
    expect(queryToggleButton()).not.toBeInTheDocument();
  });

  test('hides the button when the user cannot modify the config', () => {
    watch.mockReturnValue(watchResult(config(false), true));
    access.mockReturnValue([false, false]);
    renderWithProviders(<Harness />);
    expect(queryToggleButton()).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'More info about agentic capabilities' }),
    ).toBeInTheDocument();
  });

  test('patches the config to resume without confirmation when enabling', async () => {
    watch.mockReturnValue(watchResult(config(true), true));
    renderWithProviders(<Harness />);
    fireEvent.click(enableButton());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith(
        expect.objectContaining({ data: [{ op: 'add', path: '/spec/suspended', value: false }] }),
      ),
    );
  });

  test('opens a confirmation modal before disabling', () => {
    watch.mockReturnValue(watchResult(config(false), true));
    renderWithProviders(<Harness />);
    fireEvent.click(disableButton());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Disable agentic runs?')).toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
  });

  test('patches the config to suspend after the disable is confirmed', async () => {
    watch.mockReturnValue(watchResult(config(false), true));
    renderWithProviders(<Harness />);
    fireEvent.click(disableButton());
    confirmDisable();
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith(
        expect.objectContaining({ data: [{ op: 'add', path: '/spec/suspended', value: true }] }),
      ),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  test('creates the config when none exists yet', async () => {
    watch.mockReturnValue(watchResult<AgenticOLSConfig>(undefined, false, notFound));
    renderWithProviders(<Harness />);
    fireEvent.click(disableButton());
    confirmDisable();
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ spec: { suspended: true } }) }),
      ),
    );
  });

  test('shows a load-error alert on an unexpected load failure', () => {
    watch.mockReturnValue(watchResult<AgenticOLSConfig>(undefined, false, new Error('boom')));
    renderWithProviders(<Harness />);
    expect(
      screen.getByText('Failed to load agentic capabilities configuration'),
    ).toBeInTheDocument();
    expect(queryToggleButton()).not.toBeInTheDocument();
  });

  test('shows the server error in an alert when enabling is rejected', async () => {
    watch.mockReturnValue(watchResult(config(true), true));
    patch.mockRejectedValue(new Error('resume rejected until cleanup is confirmed'));
    renderWithProviders(<Harness />);
    fireEvent.click(enableButton());
    expect(await screen.findByText('Failed to update agentic capabilities')).toBeInTheDocument();
    expect(screen.getByText('resume rejected until cleanup is confirmed')).toBeInTheDocument();
  });

  test('shows both the load error and a rejected enable', async () => {
    watch.mockReturnValue(watchResult(config(true), true, new Error('watch lost')));
    patch.mockRejectedValue(new Error('resume rejected until cleanup is confirmed'));
    renderWithProviders(<Harness />);
    fireEvent.click(enableButton());
    expect(await screen.findByText('Failed to update agentic capabilities')).toBeInTheDocument();
    expect(screen.getByText('resume rejected until cleanup is confirmed')).toBeInTheDocument();
    expect(
      screen.getByText('Failed to load agentic capabilities configuration'),
    ).toBeInTheDocument();
    expect(screen.getByText('watch lost')).toBeInTheDocument();
  });

  test('keeps a failed disable out of the header alert when there is also a load error', async () => {
    watch.mockReturnValue(watchResult(config(false), true, new Error('watch lost')));
    patch.mockRejectedValue(new Error('denied'));
    renderWithProviders(<Harness />);
    fireEvent.click(disableButton());
    confirmDisable();
    expect(await within(screen.getByRole('dialog')).findByText('denied')).toBeInTheDocument();
    expect(screen.getByText('watch lost')).toBeInTheDocument();
    expect(screen.queryByText('Failed to update agentic capabilities')).not.toBeInTheDocument();
  });

  test('shows a failed disable only in the confirmation modal', async () => {
    watch.mockReturnValue(watchResult(config(false), true));
    patch.mockRejectedValue(new Error('denied'));
    renderWithProviders(<Harness />);
    fireEvent.click(disableButton());
    confirmDisable();
    expect(await within(screen.getByRole('dialog')).findByText('denied')).toBeInTheDocument();
    expect(screen.queryByText('Failed to update agentic capabilities')).not.toBeInTheDocument();
  });
});
