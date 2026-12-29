import React, { useId, useState } from 'react';
import { IconChevronRight } from '@tabler/icons';

/**
 * A titled section of the Setup tab that opens and closes. Closed, its header shows a
 * one-line summary of what is inside. The header stays clickable during a run, so the
 * settings can still be looked at; only the contents are disabled.
 */
const CollapsibleSection = ({ title, summary, warning = false, defaultOpen = false, disabled = false, testId, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();

  return (
    <section className={`collapsible-section ${open ? 'is-open' : ''}`} data-testid={testId}>
      <button
        type="button"
        className="collapsible-section-header"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen(!open)}
        data-testid={`${testId}-toggle`}
      >
        <IconChevronRight className="collapsible-section-chevron" size={14} strokeWidth={1.5} aria-hidden="true" />
        <span className="collapsible-section-title">{title}</span>
        {!open && summary && (
          <span className={`collapsible-section-summary ${warning ? 'is-warning' : ''}`} data-testid={`${testId}-summary`}>
            {summary}
          </span>
        )}
      </button>
      {open && (
        <fieldset id={bodyId} disabled={disabled} className="collapsible-section-body">
          {children}
        </fieldset>
      )}
    </section>
  );
};

export default CollapsibleSection;
