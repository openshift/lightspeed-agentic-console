// @vitest-environment jsdom
import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  ColumnLayout,
  RowFilter,
  TableColumn,
  useK8sWatchResource,
} from '@openshift-console/dynamic-plugin-sdk';
import type { AgenticRunCondition, AgenticRunK8s } from '../../models/agenticrun';
import { renderWithProviders, screen, within } from '../../test-render';
import RunListPage from './RunListPage';

let columnLayout: ColumnLayout | undefined;
let savedColumnIDs: string[] | undefined;
let visibleNames: string[] | undefined;
let rowFilters: RowFilter<AgenticRunK8s>[] = [];
let tableColumns: TableColumn<AgenticRunK8s>[] = [];

vi.mock('@openshift-console/dynamic-plugin-sdk', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  k8sDelete: vi.fn(),
  ListPageBody: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ListPageFilter: (props: {
    columnLayout: ColumnLayout;
    rowFilters: RowFilter<AgenticRunK8s>[];
  }) => {
    columnLayout = props.columnLayout;
    rowFilters = props.rowFilters;
    return (
      <ul>
        {props.rowFilters.map(({ filterGroupName, items, type }) => (
          <li data-test={`filter-${type}`} key={type}>
            {filterGroupName}: {items.map(({ title }) => title).join(', ')}
          </li>
        ))}
      </ul>
    );
  },
  ListPageHeader: ({ title, children }: { title: string; children: ReactNode }) => (
    <div>
      {title}
      {children}
    </div>
  ),
  TableData: ({
    activeColumnIDs,
    children,
    id,
  }: {
    activeColumnIDs: Set<string>;
    children: ReactNode;
    id: string;
  }) => (activeColumnIDs.has(id) ? <td data-test={`cell-${id}`}>{children}</td> : null),
  // Mirrors the console: saved selections win, otherwise additional columns are hidden
  useActiveColumns: ({ columns }: { columns: TableColumn<AgenticRunK8s>[] }) => [
    columns.filter(({ additional, id }) =>
      savedColumnIDs ? id === '' || savedColumnIDs.includes(id) : !additional,
    ),
    true,
  ],
  useListPageFilter: (runs: AgenticRunK8s[] | undefined) => [
    runs,
    visibleNames ? runs?.filter((run) => visibleNames?.includes(run.metadata.name)) : runs,
    vi.fn(),
  ],
  VirtualizedTable: ({
    columns,
    data,
    Row,
  }: {
    columns: TableColumn<AgenticRunK8s>[];
    data: AgenticRunK8s[] | undefined;
    Row: ComponentType<{ obj: AgenticRunK8s; activeColumnIDs: Set<string> }>;
  }) => {
    tableColumns = columns;
    return (
      <table>
        <thead>
          <tr>
            {columns.map(({ id, title }) => (
              <th key={id}>{title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data?.map((obj) => (
            <tr key={obj.metadata.name}>
              <Row activeColumnIDs={new Set(columns.map(({ id }) => id))} obj={obj} />
            </tr>
          ))}
        </tbody>
      </table>
    );
  },
}));

vi.mock('../AgenticLayout', () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('../../hooks/useAgenticCapabilities', () => ({
  useAgenticCapabilities: () => ({ hasAlert: false }),
}));
vi.mock('./AgenticCapabilitiesActions', () => ({ default: () => null }));

const makeRun = (name: string, targetCluster?: string): AgenticRunK8s => ({
  apiVersion: 'agentic.openshift.io/v1alpha1',
  kind: 'AgenticRun',
  metadata: { name, namespace: 'default' },
  spec: { request: 'Help', ...(targetCluster === undefined ? {} : { targetCluster }) },
});

const watch = vi.mocked(useK8sWatchResource);

const renderRuns = (runs: AgenticRunK8s[]) => {
  watch.mockReturnValue([runs, true, undefined]);
  return renderWithProviders(<RunListPage />);
};

const makeRunWithStatus = (
  name: string,
  conditions: AgenticRunCondition[],
  deleteAfter?: string,
): AgenticRunK8s => ({
  ...makeRun(name),
  status: { conditions, ...(deleteAfter === undefined ? {} : { deleteAfter }) },
});

const completed: AgenticRunCondition[] = [{ status: 'True', type: 'Verified' }];
const analyzing: AgenticRunCondition[] = [{ status: 'Unknown', type: 'Analyzed' }];

afterEach(() => {
  columnLayout = undefined;
  rowFilters = [];
  savedColumnIDs = undefined;
  tableColumns = [];
  visibleNames = undefined;
  vi.clearAllMocks();
});

describe('RunListPage columns', () => {
  test.each([undefined, 'remote-cluster'])(
    'renders the supported columns (%s)',
    (targetCluster) => {
      renderRuns([makeRun('first', targetCluster)]);

      const expectedColumns = [
        'Name',
        ...(targetCluster ? ['Target cluster'] : []),
        'Trigger domain',
        'Status',
        'Created',
        '',
      ];
      expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual(
        expectedColumns,
      );
      expect(screen.getAllByRole('cell')).toHaveLength(expectedColumns.length);
    },
  );
});

describe('RunListPage column management', () => {
  test('lists all columns, with tokens and deletion time as additional', () => {
    renderRuns([makeRun('first')]);

    expect(columnLayout?.id).toBe('agentic.openshift.io~v1alpha1~AgenticRun');
    expect(columnLayout?.type).toBe('agentic run');
    expect(columnLayout?.columns.map(({ additional, id }) => ({ additional, id }))).toEqual([
      { additional: undefined, id: 'name' },
      { additional: undefined, id: 'target-cluster' },
      { additional: undefined, id: 'trigger-domain' },
      { additional: undefined, id: 'phase' },
      { additional: true, id: 'tokens' },
      { additional: undefined, id: 'age' },
      { additional: true, id: 'deletion-time' },
      { additional: undefined, id: '' },
    ]);
  });

  test.each([
    ['deletion-time', 'Deletion time'],
    ['tokens', 'Tokens (in / out)'],
  ])('hides the %s column by default', (id, title) => {
    renderRuns([makeRun('first')]);

    expect(screen.queryByRole('columnheader', { name: title })).toBeNull();
    expect(screen.queryAllByTestId(`cell-${id}`)).toHaveLength(0);
    expect(columnLayout?.selectedColumns.has(id)).toBe(false);
  });

  test('renders only the columns the user selected', () => {
    savedColumnIDs = ['name', 'tokens'];
    renderRuns([makeRun('first')]);

    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Name',
      'Tokens (in / out)',
      '',
    ]);
    expect(screen.getAllByRole('cell')).toHaveLength(3);
    expect([...(columnLayout?.selectedColumns ?? [])]).toEqual(['name', 'tokens', '']);
  });

  test('keeps the target cluster column hidden when selected but no run has one', () => {
    savedColumnIDs = ['name', 'target-cluster'];
    renderRuns([makeRun('first')]);

    expect(screen.queryByRole('columnheader', { name: 'Target cluster' })).toBeNull();
    expect(columnLayout?.selectedColumns.has('target-cluster')).toBe(true);
  });

  test('hides the target cluster column when deselected', () => {
    savedColumnIDs = ['name'];
    renderRuns([makeRun('first', 'remote-cluster')]);

    expect(screen.queryByRole('columnheader', { name: 'Target cluster' })).toBeNull();
    expect(screen.queryAllByTestId('cell-target-cluster')).toHaveLength(0);
  });
});

describe('RunListPage target cluster column', () => {
  test('is hidden when no run has the field', () => {
    renderRuns([makeRun('first'), makeRun('second')]);

    expect(screen.queryByRole('columnheader', { name: 'Target cluster' })).not.toBeInTheDocument();
    expect(screen.queryAllByTestId('cell-target-cluster')).toHaveLength(0);
  });

  test('shows the value and a dash for missing or blank values', () => {
    renderRuns([
      makeRun('present', 'remote-cluster'),
      makeRun('missing'),
      makeRun('blank', ''),
      makeRun('whitespace', '   '),
    ]);

    expect(screen.getByRole('columnheader', { name: 'Target cluster' })).toBeInTheDocument();
    const rows = screen.getAllByRole('row').slice(1);
    expect(within(rows[0]).getByTestId('cell-target-cluster')).toHaveTextContent('remote-cluster');
    rows.slice(1).forEach((row) => {
      expect(within(row).getByTestId('cell-target-cluster')).toHaveTextContent(/^-$/);
    });
  });

  test('updates the column when watched runs change', () => {
    const { rerender } = renderRuns([makeRun('first')]);
    expect(screen.queryByRole('columnheader', { name: 'Target cluster' })).not.toBeInTheDocument();

    watch.mockReturnValue([[makeRun('first', 'remote-cluster')], true, undefined]);
    rerender(<RunListPage />);
    expect(screen.getByRole('columnheader', { name: 'Target cluster' })).toBeInTheDocument();
    expect(screen.getByTestId('cell-target-cluster')).toHaveTextContent('remote-cluster');

    watch.mockReturnValue([[makeRun('first', '   ')], true, undefined]);
    rerender(<RunListPage />);
    expect(screen.queryByRole('columnheader', { name: 'Target cluster' })).not.toBeInTheDocument();
  });

  test('hides the column when all values are empty or whitespace', () => {
    renderRuns([makeRun('blank', ''), makeRun('whitespace', '   '), makeRun('missing')]);

    expect(screen.queryByRole('columnheader', { name: 'Target cluster' })).not.toBeInTheDocument();
    expect(screen.queryAllByTestId('cell-target-cluster')).toHaveLength(0);
  });

  test('keeps the column when the run with the field is filtered out', () => {
    visibleNames = ['missing'];
    renderRuns([makeRun('present', 'remote-cluster'), makeRun('missing')]);

    expect(screen.getByRole('columnheader', { name: 'Target cluster' })).toBeInTheDocument();
    expect(screen.getByTestId('cell-target-cluster')).toHaveTextContent('-');
    expect(screen.queryByText('remote-cluster')).not.toBeInTheDocument();
  });

  test.each<['asc' | 'desc', string[]]>([
    ['asc', ['missing', 'alpha-run', 'zeta-run']],
    ['desc', ['zeta-run', 'alpha-run', 'missing']],
  ])('sorts %s', (direction, expected) => {
    const runs = [makeRun('zeta-run', 'zeta'), makeRun('missing'), makeRun('alpha-run', ' alpha ')];
    renderRuns(runs);

    const sort = tableColumns.find(({ id }) => id === 'target-cluster')?.sort;
    expect(typeof sort).toBe('function');
    const sorted = (sort as (data: AgenticRunK8s[], dir: string) => AgenticRunK8s[])(
      runs,
      direction,
    );
    expect(sorted.map((run) => run.metadata.name)).toEqual(expected);
  });
});

describe('RunListPage target cluster filter', () => {
  const getTargetClusterFilter = () => rowFilters.find(({ type }) => type === 'target-cluster');

  test('is hidden when no run has a non-blank value', () => {
    renderRuns([makeRun('missing'), makeRun('blank', ''), makeRun('whitespace', '   ')]);

    expect(screen.queryByTestId('filter-target-cluster')).not.toBeInTheDocument();
    expect(getTargetClusterFilter()).toBeUndefined();
  });

  test('lists distinct, sorted, trimmed values', () => {
    renderRuns([
      makeRun('first', 'zeta'),
      makeRun('second', ' alpha '),
      makeRun('third', 'zeta'),
      makeRun('missing'),
    ]);

    expect(screen.getByTestId('filter-target-cluster')).toHaveTextContent(
      /^Target cluster: alpha, zeta$/,
    );
  });

  test('matches runs by selected target cluster', () => {
    const runs = [makeRun('alpha-run', ' alpha '), makeRun('zeta-run', 'zeta'), makeRun('missing')];
    renderRuns(runs);

    const filter = getTargetClusterFilter()?.filter;
    const matches = (selected: string[]) =>
      runs.filter((run) => filter?.({ all: [], selected }, run)).map((run) => run.metadata.name);

    expect(matches([])).toEqual(['alpha-run', 'zeta-run', 'missing']);
    expect(matches(['alpha'])).toEqual(['alpha-run']);
    expect(matches(['alpha', 'zeta'])).toEqual(['alpha-run', 'zeta-run']);
  });
});

describe('RunListPage deletion time column', () => {
  beforeEach(() => {
    savedColumnIDs = ['name', 'deletion-time'];
  });

  const deletionCell = (name: string) =>
    within(screen.getByRole('link', { name }).closest('tr') as HTMLElement).getByTestId(
      'cell-deletion-time',
    );

  test.each<[string, AgenticRunCondition[]]>([
    ['Completed', completed],
    ['Denied', [{ status: 'True', type: 'Denied' }]],
    ['EmergencyStopped', [{ status: 'True', type: 'EmergencyStopped' }]],
    ['Escalated', [{ status: 'True', type: 'Escalated' }]],
    ['Failed', [{ status: 'False', type: 'Analyzed' }]],
  ])('shows the deletion time for a %s run', (_phase, conditions) => {
    renderRuns([makeRunWithStatus('run', conditions, '2026-07-01T00:00:00Z')]);

    expect(within(deletionCell('run')).getByTestId('timestamp')).toHaveTextContent(
      '2026-07-01T00:00:00Z',
    );
  });

  test('shows a dash for a non-terminal run, even with a stale deletion time', () => {
    renderRuns([makeRunWithStatus('run', analyzing, '2026-07-01T00:00:00Z')]);

    expect(deletionCell('run')).toHaveTextContent(/^-$/);
  });

  test('shows a dash for a terminal run without a deletion time', () => {
    renderRuns([makeRunWithStatus('run', completed), makeRun('no-status')]);

    expect(deletionCell('run')).toHaveTextContent(/^-$/);
    expect(deletionCell('no-status')).toHaveTextContent(/^-$/);
  });

  test.each<['asc' | 'desc', string[]]>([
    ['asc', ['early', 'late', 'missing', 'non-terminal']],
    ['desc', ['late', 'early', 'missing', 'non-terminal']],
  ])('sorts %s with missing values last', (direction, expected) => {
    const runs = [
      makeRunWithStatus('missing', completed),
      makeRunWithStatus('late', completed, '2026-07-02T00:00:00Z'),
      makeRunWithStatus('non-terminal', analyzing, '2026-06-01T00:00:00Z'),
      makeRunWithStatus('early', completed, '2026-07-01T00:00:00Z'),
    ];
    renderRuns(runs);

    const sort = tableColumns.find(({ id }) => id === 'deletion-time')?.sort;
    expect(typeof sort).toBe('function');
    const sorted = (sort as (data: AgenticRunK8s[], dir: string) => AgenticRunK8s[])(
      runs,
      direction,
    );
    expect(sorted.map((run) => run.metadata.name)).toEqual(expected);
  });
});
