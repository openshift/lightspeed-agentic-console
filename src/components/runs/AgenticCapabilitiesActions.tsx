import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Popover } from '@patternfly/react-core';
import { OutlinedQuestionCircleIcon } from '@patternfly/react-icons';

import { AgenticCapabilities } from '../../hooks/useAgenticCapabilities';
import { ConfirmationModal } from '../ConfirmationModal';

type AgenticCapabilitiesActionsProps = {
  capabilities: AgenticCapabilities;
};

const AgenticCapabilitiesActions: React.FC<AgenticCapabilitiesActionsProps> = ({
  capabilities,
}) => {
  const { t } = useTranslation('plugin__lightspeed-agentic-console-plugin');
  const {
    canToggle,
    cancelDisable,
    confirmDisable,
    enable,
    isConfirmingDisable,
    isEnabled,
    requestDisable,
    saving,
    updateError,
  } = capabilities;

  return (
    <>
      {canToggle && (
        <Button
          isDisabled={saving}
          isLoading={saving && !isConfirmingDisable}
          onClick={isEnabled ? requestDisable : enable}
          variant={isEnabled ? 'danger' : 'primary'}
        >
          {isEnabled ? t('Disable agentic runs') : t('Enable agentic runs')}
        </Button>
      )}
      <Popover
        bodyContent={
          <>
            {t('Controls the autonomous analysis engine for this cluster.')}
            <br />
            <br />
            <strong>{t('When enabled:')}</strong>{' '}
            {t(
              'The AI actively monitors incoming alerts, collects diagnostic logs, correlates telemetry, and creates structured remediation plans.',
            )}
            <br />
            <br />
            <strong>{t('When disabled:')}</strong>{' '}
            {t(
              'The engine goes entirely code-silent. Background analysis halts, in-progress runs are permanently terminated, and API token consumption drops to zero.',
            )}
          </>
        }
        headerContent={t('Cluster agentic capabilities')}
      >
        <Button
          aria-label={t('More info about agentic capabilities')}
          icon={<OutlinedQuestionCircleIcon />}
          variant="plain"
        />
      </Popover>
      <ConfirmationModal
        actionLabel={t('Disable agentic runs')}
        actionVariant="danger"
        body={t(
          'Immediately stops all active runs and background analysis for this cluster. Any runs currently in progress will be permanently terminated. You can re-enable agentic capabilities at any time to start new runs.',
        )}
        error={updateError}
        isLoading={saving}
        isOpen={isConfirmingDisable}
        onAction={confirmDisable}
        onClose={cancelDisable}
        title={t('Disable agentic runs?')}
      />
    </>
  );
};

export default AgenticCapabilitiesActions;
