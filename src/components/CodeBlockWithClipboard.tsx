import {
  ClipboardCopyButton,
  CodeBlock,
  CodeBlockAction,
  CodeBlockCode,
  ExpandableSection,
  ExpandableSectionToggle,
} from '@patternfly/react-core';
import { type FC, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface CodeBlockWithClipboardProps {
  code: string;
  maxLines?: number;
}

const DEFAULT_MAX_LINES = 20;

export const CodeBlockWithClipboard: FC<CodeBlockWithClipboardProps> = ({
  code,
  maxLines = DEFAULT_MAX_LINES,
}) => {
  const { t } = useTranslation('plugin__lightspeed-agentic-console-plugin');
  const [copyStatus, setCopyStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [isExpanded, setIsExpanded] = useState(false);
  const id = useId();
  const toggleId = `code-block-toggle-${id}`;
  const contentId = `code-block-expand-${id}`;

  const lines = code.split('\n');
  const isExpandable = lines.length > maxLines;
  const displayCode = isExpandable ? lines.slice(0, maxLines).join('\n') : code;
  const expandedCode = isExpandable ? lines.slice(maxLines).join('\n') : '';

  const actions = (
    <CodeBlockAction>
      <ClipboardCopyButton
        exitDelay={copyStatus === 'idle' ? 600 : 1500}
        id={`copy-code-button-${id}`}
        onClick={() => {
          if (!navigator.clipboard) {
            setCopyStatus('error');
            return;
          }
          navigator.clipboard.writeText(code).then(
            () => setCopyStatus('success'),
            () => setCopyStatus('error'),
          );
        }}
        onTooltipHidden={() => setCopyStatus('idle')}
        variant="plain"
      >
        {copyStatus === 'success' && t('Successfully copied to clipboard!')}
        {copyStatus === 'error' && t('Failed to copy to clipboard')}
        {copyStatus === 'idle' && t('Copy to clipboard')}
      </ClipboardCopyButton>
    </CodeBlockAction>
  );

  return (
    <CodeBlock actions={actions}>
      <CodeBlockCode aria-label={t('Copyable code')}>
        {displayCode}

        {isExpandable && (
          <ExpandableSection
            contentId={contentId}
            isDetached
            isExpanded={isExpanded}
            toggleId={toggleId}
          >
            {expandedCode}
          </ExpandableSection>
        )}
      </CodeBlockCode>
      {isExpandable && (
        <ExpandableSectionToggle
          contentId={contentId}
          direction="up"
          isExpanded={isExpanded}
          onToggle={setIsExpanded}
          toggleId={toggleId}
        >
          {isExpanded ? t('Show less') : t('Show more')}
        </ExpandableSectionToggle>
      )}
    </CodeBlock>
  );
};
