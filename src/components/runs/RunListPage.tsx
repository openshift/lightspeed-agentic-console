import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import {
  ColumnLayout,
  k8sDelete,
  ListPageBody,
  ListPageFilter,
  ListPageHeader,
  ResourceIcon,
  RowFilter,
  RowProps,
  TableColumn,
  TableData,
  Timestamp,
  useAccessReview,
  useActiveColumns,
  useK8sWatchResource,
  useListPageFilter,
  VirtualizedTable,
} from '@openshift-console/dynamic-plugin-sdk';
import {
  Button,
  Content,
  ContentVariants,
  Dropdown,
  DropdownItem,
  DropdownList,
  EmptyState,
  EmptyStateBody,
  Flex,
  Icon,
  Label,
  MenuToggle,
} from '@patternfly/react-core';
import { CogIcon, EllipsisVIcon, SearchIcon } from '@patternfly/react-icons';
import RhUiInformationFillIcon from '@patternfly/react-icons/dist/esm/icons/rh-ui-information-fill-icon';

import {
  AgenticRunCondition,
  AgenticRunK8s,
  derivePhaseFromConditions,
  LightspeedAgenticRunGVK,
  LightspeedAgenticRunModel,
} from '../../models/agenticrun';
import { TERMINAL_PHASES } from '../../models/agenticrun-views';
import { useAgenticCapabilities } from '../../hooks/useAgenticCapabilities';
import { RUN_LABEL_SOURCE } from '../../constants';
import { compareTokenUsage, formatTokenCell } from '../../utils/token-utils';
import AgenticLayout from '../AgenticLayout';
import { ConfirmationModal } from '../ConfirmationModal';
import PreviewBadge from '../PreviewBadge';
import AgenticCapabilitiesActions from './AgenticCapabilitiesActions';
import AgenticCapabilitiesAlert from './AgenticCapabilitiesAlert';
import { RunPhaseLabel } from './detail/RunPhaseLabel';

const COLUMN_MANAGEMENT_ID = [
  LightspeedAgenticRunGVK.group,
  LightspeedAgenticRunGVK.version,
  LightspeedAgenticRunGVK.kind,
].join('~');

const getTriggerDomain = (obj: AgenticRunK8s): string =>
  obj.metadata?.labels?.[RUN_LABEL_SOURCE] || '';

const getTargetCluster = (obj: AgenticRunK8s): string => obj.spec?.targetCluster?.trim() ?? '';

// The operator clears deleteAfter when a revision moves a run out of a terminal phase, but guard
// against a stale value so non-terminal runs never show a misleading deletion time
const getDeletionTime = (obj: AgenticRunK8s): string | undefined => {
  const phase = derivePhaseFromConditions(obj.status?.conditions as AgenticRunCondition[]);
  return TERMINAL_PHASES.includes(phase) ? obj.status?.deleteAfter || undefined : undefined;
};

const toEpoch = (timestamp?: string): number | undefined => {
  const ms = timestamp ? Date.parse(timestamp) : NaN;
  return Number.isNaN(ms) ? undefined : ms;
};

// Runs without a deletion time sort to the end regardless of direction
const sortByDeletionTime = (data: AgenticRunK8s[], direction: 'asc' | 'desc'): AgenticRunK8s[] =>
  [...data].sort((a, b) => {
    const ta = toEpoch(getDeletionTime(a));
    const tb = toEpoch(getDeletionTime(b));
    if (ta === undefined || tb === undefined) {
      return (ta === undefined ? 1 : 0) - (tb === undefined ? 1 : 0);
    }
    return direction === 'desc' ? tb - ta : ta - tb;
  });

const RunKebab: React.FC<{
  obj: AgenticRunK8s;
  canDelete: boolean;
  onDelete: (obj: AgenticRunK8s) => void;
}> = ({ obj, canDelete, onDelete }) => {
  const { t } = useTranslation('plugin__lightspeed-agentic-console-plugin');
  const [isOpen, setIsOpen] = React.useState(false);

  return (
    <Dropdown
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      popperProps={{ position: 'right' }}
      toggle={(toggleRef) => (
        <MenuToggle
          aria-label={t('Actions for {{name}}', { name: obj.metadata.name })}
          isExpanded={isOpen}
          onClick={() => setIsOpen((prev) => !prev)}
          ref={toggleRef}
          variant="plain"
        >
          <EllipsisVIcon />
        </MenuToggle>
      )}
    >
      <DropdownList>
        <DropdownItem
          isDisabled={!canDelete}
          key="delete"
          onClick={() => {
            setIsOpen(false);
            onDelete(obj);
          }}
        >
          {t('Delete')}
        </DropdownItem>
      </DropdownList>
    </Dropdown>
  );
};

const NoRunsMsg: React.FC = () => {
  const { t } = useTranslation('plugin__lightspeed-agentic-console-plugin');
  return (
    <EmptyState headingLevel="h2" icon={SearchIcon} titleText={t('No runs')}>
      <EmptyStateBody>
        {t('Runs are created by adapters or by user request. No runs have been created yet.')}
      </EmptyStateBody>
    </EmptyState>
  );
};

const FilteredEmptyMsg: React.FC = () => {
  const { t } = useTranslation('plugin__lightspeed-agentic-console-plugin');
  return (
    <EmptyState headingLevel="h2" icon={SearchIcon} titleText={t('No results found')}>
      <EmptyStateBody>
        {t('No runs match the current filters. Try adjusting your filters.')}
      </EmptyStateBody>
    </EmptyState>
  );
};

const RunListPage: React.FC = () => {
  const { t } = useTranslation('plugin__lightspeed-agentic-console-plugin');
  const navigate = useNavigate();
  const capabilities = useAgenticCapabilities();

  const [runs, loaded, loadError] = useK8sWatchResource<AgenticRunK8s[]>({
    groupVersionKind: LightspeedAgenticRunGVK,
    isList: true,
    namespaced: true,
  });

  const [canDelete] = useAccessReview({
    group: LightspeedAgenticRunModel.apiGroup,
    resource: LightspeedAgenticRunModel.plural,
    verb: 'delete',
  });

  const [deleteTarget, setDeleteTarget] = React.useState<AgenticRunK8s | null>(null);
  const [deleteError, setDeleteError] = React.useState('');
  const [deleteInProgress, setDeleteInProgress] = React.useState(false);

  const handleDelete = React.useCallback(async () => {
    if (!deleteTarget) {
      return;
    }
    setDeleteInProgress(true);
    setDeleteError('');
    try {
      await k8sDelete({ model: LightspeedAgenticRunModel, resource: deleteTarget });
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeleteInProgress(false);
    }
  }, [deleteTarget]);

  // Use the full watch result so filtering cannot hide the column for other runs.
  const showTargetCluster = (runs ?? []).some((run) => getTargetCluster(run) !== '');

  const columns: TableColumn<AgenticRunK8s>[] = React.useMemo(
    () => [
      { id: 'name', sort: 'metadata.name', title: t('Name') },
      {
        id: 'target-cluster',
        sort: (data, direction) =>
          [...data].sort((a, b) => {
            const cmp = getTargetCluster(a).localeCompare(getTargetCluster(b));
            return direction === 'desc' ? -cmp : cmp;
          }),
        title: t('Target cluster'),
      },
      {
        id: 'trigger-domain',
        sort: (data, direction) =>
          [...data].sort((a, b) => {
            const cmp = getTriggerDomain(a).localeCompare(getTriggerDomain(b));
            return direction === 'desc' ? -cmp : cmp;
          }),
        title: t('Trigger domain'),
      },
      {
        id: 'phase',
        sort: (data, direction) =>
          [...data].sort((a, b) => {
            const pa = derivePhaseFromConditions(a.status?.conditions as AgenticRunCondition[]);
            const pb = derivePhaseFromConditions(b.status?.conditions as AgenticRunCondition[]);
            const cmp = pa.localeCompare(pb);
            return direction === 'desc' ? -cmp : cmp;
          }),
        title: t('Status'),
      },
      {
        additional: true,
        id: 'tokens',
        sort: (data, direction) => compareTokenUsage(data, direction),
        title: t('Tokens (in / out)'),
      },
      { id: 'age', sort: 'metadata.creationTimestamp', title: t('Created') },
      {
        additional: true,
        id: 'deletion-time',
        sort: sortByDeletionTime,
        title: t('Deletion time'),
      },
      { id: '', props: { className: 'pf-v6-c-table__action' }, title: '' },
    ],
    [t],
  );

  const [userColumns, columnPreferenceLoaded] = useActiveColumns<AgenticRunK8s>({
    columnManagementID: COLUMN_MANAGEMENT_ID,
    columns,
    showNamespaceOverride: false,
  });

  // Target cluster stays hidden while no run has one, even if the user selected it
  const activeColumns = React.useMemo(
    () => userColumns.filter(({ id }) => showTargetCluster || id !== 'target-cluster'),
    [showTargetCluster, userColumns],
  );

  const columnLayout: ColumnLayout = React.useMemo(
    () => ({
      columns,
      id: COLUMN_MANAGEMENT_ID,
      selectedColumns: new Set(userColumns.map(({ id }) => id)),
      type: t('agentic run'),
    }),
    [columns, t, userColumns],
  );

  const RunRow = React.useCallback<React.FC<RowProps<AgenticRunK8s>>>(
    ({ activeColumnIDs, obj }) => {
      const triggerDomain = getTriggerDomain(obj);
      const phase = derivePhaseFromConditions(obj.status?.conditions as AgenticRunCondition[]);
      const deletionTime = getDeletionTime(obj);
      const detailPath = `/lightspeed/runs/${obj.metadata.namespace}/${obj.metadata.name}`;
      return (
        <>
          <TableData activeColumnIDs={activeColumnIDs} id="name">
            <ResourceIcon groupVersionKind={LightspeedAgenticRunGVK} />{' '}
            <Link to={detailPath}>{obj.metadata.name}</Link>
          </TableData>
          <TableData activeColumnIDs={activeColumnIDs} id="target-cluster">
            {getTargetCluster(obj) || '-'}
          </TableData>
          <TableData activeColumnIDs={activeColumnIDs} id="trigger-domain">
            {triggerDomain ? <Label variant="outline">{triggerDomain}</Label> : '-'}
          </TableData>
          <TableData activeColumnIDs={activeColumnIDs} id="phase">
            <RunPhaseLabel phase={phase} />
          </TableData>
          <TableData activeColumnIDs={activeColumnIDs} id="tokens">
            {formatTokenCell(obj)}
          </TableData>
          <TableData activeColumnIDs={activeColumnIDs} id="age">
            <Timestamp timestamp={obj.metadata.creationTimestamp} />
          </TableData>
          <TableData activeColumnIDs={activeColumnIDs} id="deletion-time">
            {deletionTime ? <Timestamp timestamp={deletionTime} /> : '-'}
          </TableData>
          <TableData activeColumnIDs={activeColumnIDs} className="pf-v6-c-table__action" id="">
            <RunKebab canDelete={canDelete} obj={obj} onDelete={setDeleteTarget} />
          </TableData>
        </>
      );
    },
    [canDelete],
  );

  const filters: RowFilter<AgenticRunK8s>[] = React.useMemo(() => {
    const toItems = (getValue: (obj: AgenticRunK8s) => string) =>
      Array.from(new Set((runs || []).map(getValue).filter(Boolean)))
        .sort()
        .map((value) => ({ id: value, title: value }));

    const phaseFilter: RowFilter<AgenticRunK8s> = {
      filter: (filterValue, obj) => {
        const selected = filterValue?.selected || [];
        const phase = derivePhaseFromConditions(obj?.status?.conditions as AgenticRunCondition[]);
        return !selected.length || selected.includes(phase);
      },
      filterGroupName: t('Phase'),
      items: [
        { id: 'Pending', title: t('Pending') },
        { id: 'Analyzing', title: t('Analyzing') },
        { id: 'Proposed', title: t('Proposed') },
        { id: 'Executing', title: t('Executing') },
        { id: 'Verifying', title: t('Verifying') },
        { id: 'Escalating', title: t('Escalating') },
        { id: 'Completed', title: t('Completed') },
        { id: 'Failed', title: t('Failed') },
        { id: 'Denied', title: t('Denied') },
        { id: 'Escalated', title: t('Escalated') },
        { id: 'EmergencyStopped', title: t('Emergency stopped') },
      ],
      reducer: (obj) => derivePhaseFromConditions(obj?.status?.conditions as AgenticRunCondition[]),
      type: 'run-phase',
    };

    const triggerDomainFilter: RowFilter<AgenticRunK8s> = {
      filter: (filterValue, obj) => {
        const selected = filterValue?.selected || [];
        return !selected.length || selected.includes(getTriggerDomain(obj));
      },
      filterGroupName: t('Trigger domain'),
      items: toItems(getTriggerDomain),
      reducer: getTriggerDomain,
      type: 'trigger-domain',
    };

    const targetClusterItems = toItems(getTargetCluster);
    const targetClusterFilter: RowFilter<AgenticRunK8s> = {
      filter: (filterValue, obj) => {
        const selected = filterValue?.selected || [];
        return !selected.length || selected.includes(getTargetCluster(obj));
      },
      filterGroupName: t('Target cluster'),
      items: targetClusterItems,
      reducer: getTargetCluster,
      type: 'target-cluster',
    };

    return [
      phaseFilter,
      triggerDomainFilter,
      ...(targetClusterItems.length ? [targetClusterFilter] : []),
    ];
  }, [runs, t]);

  const [data, filteredData, onFilterChange] = useListPageFilter(runs, filters);

  return (
    <AgenticLayout>
      <ListPageHeader
        badge={<PreviewBadge />}
        helpAlert={
          capabilities.hasAlert ? (
            <AgenticCapabilitiesAlert capabilities={capabilities} />
          ) : undefined
        }
        helpText={
          <Content component={ContentVariants.small}>
            <Icon status="info">
              <RhUiInformationFillIcon />
            </Icon>{' '}
            {t(
              'The autonomous features of OpenShift Lightspeed use AI technology to generate output. Always review AI-generated content prior to use.',
            )}
          </Content>
        }
        title={t('Agentic runs')}
      >
        <Flex alignItems={{ default: 'alignItemsCenter' }} gap={{ default: 'gapXs' }}>
          <Button
            aria-label={t('Configuration')}
            icon={
              <Icon size="xl">
                <CogIcon />
              </Icon>
            }
            onClick={() => navigate('/lightspeed/configuration')}
            variant="plain"
          />
          <AgenticCapabilitiesActions capabilities={capabilities} />
        </Flex>
      </ListPageHeader>
      <ListPageBody>
        <ListPageFilter
          columnLayout={columnLayout}
          data={data}
          loaded={loaded}
          onFilterChange={onFilterChange}
          rowFilters={filters}
        />
        <VirtualizedTable<AgenticRunK8s>
          columns={activeColumns}
          data={filteredData}
          EmptyMsg={FilteredEmptyMsg}
          loaded={loaded && columnPreferenceLoaded}
          loadError={loadError}
          NoDataEmptyMsg={NoRunsMsg}
          Row={RunRow}
          unfilteredData={data}
        />
      </ListPageBody>

      <ConfirmationModal
        actionLabel={t('Delete')}
        actionVariant="danger"
        body={t('Are you sure you want to delete this agentic run? This action cannot be undone.')}
        error={deleteError}
        isLoading={deleteInProgress}
        isOpen={deleteTarget !== null}
        onAction={handleDelete}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteError('');
        }}
        title={t('Delete agentic run')}
      />
    </AgenticLayout>
  );
};

export default RunListPage;
