import * as path from 'path';

export const OLS_NAMESPACE = 'openshift-lightspeed';

// The console skips the guided tour ("Welcome to the new OpenShift experience" modal) for this
// user agent; the tour otherwise covers the page and hides the content under test.
export const INTEGRATION_TEST_USER_AGENT = 'ConsoleIntegrationTestEnvironment';

// First render of a console page (console bundle, plugin fetch, backend proxy round-trips) can
// exceed the default expect timeout on a fresh cluster. Use only for post-navigation assertions.
export const PAGE_LOAD_TIMEOUT = 30_000;

// Original controller replica counts saved by global setup before isolation, restored by teardown
export const CONTROLLER_STATE_FILE = path.join(__dirname, '..', '.auth', 'controllers.json');
