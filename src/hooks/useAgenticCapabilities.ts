import * as React from 'react';
import {
  k8sCreate,
  k8sPatch,
  useAccessReview,
  useK8sWatchResource,
} from '@openshift-console/dynamic-plugin-sdk';

import {
  AGENTIC_OLS_CONFIG_NAME,
  buildAgenticOLSConfig,
  buildSuspendedPatch,
  isNotFoundError,
} from '../components/runs/agenticCapabilitiesUtils';
import { AgenticOLSConfig, AgenticOLSConfigGVK, AgenticOLSConfigModel } from '../models/agenticrun';

export type AgenticCapabilities = {
  // True once the config and permission checks have finished and the user may change the config
  canToggle: boolean;
  cancelDisable: () => void;
  clearUpdateError: () => void;
  confirmDisable: () => Promise<void>;
  enable: () => Promise<void>;
  hasAlert: boolean;
  isConfirmingDisable: boolean;
  isEnabled: boolean;
  loadError: unknown;
  requestDisable: () => void;
  saving: boolean;
  updateError: string;
};

export const useAgenticCapabilities = (): AgenticCapabilities => {
  const [isConfirmingDisable, setIsConfirmingDisable] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [updateError, setUpdateError] = React.useState('');

  const [config, loaded, watchError] = useK8sWatchResource<AgenticOLSConfig>({
    groupVersionKind: AgenticOLSConfigGVK,
    name: AGENTIC_OLS_CONFIG_NAME,
  });

  const [canPatch, canPatchLoading] = useAccessReview({
    group: AgenticOLSConfigModel.apiGroup,
    resource: AgenticOLSConfigModel.plural,
    verb: 'patch',
  });

  const [canCreate, canCreateLoading] = useAccessReview({
    group: AgenticOLSConfigModel.apiGroup,
    resource: AgenticOLSConfigModel.plural,
    verb: 'create',
  });

  const configExists = !!config?.metadata?.name;
  const configAbsent = isNotFoundError(watchError);
  // A missing config is the normal "enabled" state, not an error
  const loadError = configAbsent ? undefined : watchError;
  const [canModify, accessLoading] = configExists
    ? [canPatch, canPatchLoading]
    : [canCreate, canCreateLoading];
  const ready = (loaded || configAbsent) && !accessLoading;

  const setSuspended = React.useCallback(
    async (suspended: boolean): Promise<boolean> => {
      setSaving(true);
      setUpdateError('');
      try {
        await (configExists
          ? k8sPatch({
              model: AgenticOLSConfigModel,
              resource: config,
              data: buildSuspendedPatch(suspended),
            })
          : k8sCreate({
              model: AgenticOLSConfigModel,
              data: buildAgenticOLSConfig(suspended),
            }));
        return true;
      } catch (err) {
        setUpdateError(err instanceof Error ? err.message : String(err));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [config, configExists],
  );

  const clearUpdateError = React.useCallback(() => setUpdateError(''), []);

  const requestDisable = React.useCallback(() => {
    setIsConfirmingDisable(true);
    setUpdateError('');
  }, []);

  const cancelDisable = React.useCallback(() => {
    setIsConfirmingDisable(false);
    setUpdateError('');
  }, []);

  const confirmDisable = React.useCallback(async () => {
    const success = await setSuspended(true);
    if (success) {
      setIsConfirmingDisable(false);
    }
  }, [setSuspended]);

  const enable = React.useCallback(async () => {
    await setSuspended(false);
  }, [setSuspended]);

  return {
    canToggle: ready && canModify,
    cancelDisable,
    clearUpdateError,
    confirmDisable,
    enable,
    // The confirmation modal shows its own update error
    hasAlert: !!loadError || (!!updateError && !isConfirmingDisable),
    isConfirmingDisable,
    isEnabled: !config?.spec?.suspended,
    loadError,
    requestDisable,
    saving,
    updateError,
  };
};
