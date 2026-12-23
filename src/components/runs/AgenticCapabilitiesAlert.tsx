import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertActionCloseButton } from '@patternfly/react-core';

import { AgenticCapabilities } from '../../hooks/useAgenticCapabilities';

type AgenticCapabilitiesAlertProps = {
  capabilities: AgenticCapabilities;
};

const AgenticCapabilitiesAlert: React.FC<AgenticCapabilitiesAlertProps> = ({ capabilities }) => {
  const { t } = useTranslation('plugin__lightspeed-agentic-console-plugin');
  const { clearUpdateError, isConfirmingDisable, loadError, updateError } = capabilities;

  return (
    <>
      {!!loadError && (
        <Alert
          isInline
          title={t('Failed to load agentic capabilities configuration')}
          variant="danger"
        >
          {loadError instanceof Error ? loadError.message : String(loadError)}
        </Alert>
      )}
      {/* The confirmation modal shows its own update error */}
      {updateError && !isConfirmingDisable && (
        <Alert
          actionClose={<AlertActionCloseButton onClose={clearUpdateError} />}
          isInline
          title={t('Failed to update agentic capabilities')}
          variant="danger"
        >
          {updateError}
        </Alert>
      )}
    </>
  );
};

export default AgenticCapabilitiesAlert;
