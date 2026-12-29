import React, { useState } from 'react';
import { IconDeviceFloppy, IconDots } from '@tabler/icons';
import Button from 'ui/Button/index';
import MenuDropdown from 'ui/MenuDropdown';
import SelectMenu from '../SelectMenu';

const NEW_VALUE = '__new';

/**
 * Which saved load test is open (load-tests/<name>.load.yml), whether it has
 * unsaved changes, and Save / Save as / New / Delete / Copy CLI command.
 * Naming a load test happens inline, since the app has no prompt dialog.
 */
const SavedTestBar = ({ list = [], savedId, savedName, dirty, disabled, onOpen, onNew, onSave, onDelete, cliCommand }) => {
  // null, 'save' (first save of an unsaved test) or 'saveAs' (a copy under a new name).
  const [naming, setNaming] = useState(null);
  const [name, setName] = useState('');

  const startNaming = (mode) => {
    setName(mode === 'saveAs' && savedName ? `${savedName} copy` : '');
    setNaming(mode);
  };

  const submitName = (event) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onSave({ name: trimmed, asNew: true });
    setNaming(null);
  };

  const options = [
    { value: NEW_VALUE, label: savedId ? 'New load test' : 'Unsaved load test' },
    ...list.map((entry) => ({ value: entry.id, label: entry.error ? `${entry.name} (can't be read)` : entry.name }))
  ];

  const menuItems = [
    { id: 'new', label: 'New load test', onClick: onNew, testId: 'load-test-saved-new' },
    { id: 'save-as', label: 'Save as…', onClick: () => startNaming('saveAs'), disabled: !savedId, testId: 'load-test-saved-save-as' },
    { id: 'copy-cli', label: 'Copy CLI command', onClick: () => navigator.clipboard?.writeText(cliCommand), disabled: !savedId, testId: 'load-test-saved-copy-cli' },
    { id: 'delete', label: 'Delete', onClick: onDelete, disabled: !savedId, testId: 'load-test-saved-delete' }
  ];

  if (naming) {
    return (
      <form className="saved-test-bar" onSubmit={submitName} data-testid="load-test-saved-naming">
        <input
          className="textbox saved-test-name"
          autoFocus
          value={name}
          placeholder="Name, e.g. Checkout"
          aria-label="Load test name"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => event.key === 'Escape' && setNaming(null)}
          data-testid="load-test-saved-name"
        />
        <Button size="sm" type="submit" disabled={!name.trim()} data-testid="load-test-saved-name-confirm">Save</Button>
        <Button size="sm" variant="ghost" color="secondary" onClick={() => setNaming(null)}>Cancel</Button>
        <span className="text-xs text-muted">Saved to load-tests/ in the collection</span>
      </form>
    );
  }

  return (
    <div className="saved-test-bar" data-testid="load-test-saved-bar">
      <span className="saved-test-picker">
        <SelectMenu
          value={savedId || NEW_VALUE}
          options={options}
          disabled={disabled}
          onChange={(value) => (value === NEW_VALUE ? onNew() : onOpen(value))}
          testId="load-test-saved-picker"
          ariaLabel="Saved load test"
        />
      </span>
      {dirty && <span className="unsaved-dot" title="Unsaved changes" aria-label="Unsaved changes" data-testid="load-test-unsaved" />}
      <Button
        size="sm"
        variant="outline"
        color="secondary"
        icon={<IconDeviceFloppy size={14} />}
        disabled={disabled || (savedId && !dirty)}
        onClick={() => (savedId ? onSave({ name: savedName }) : startNaming('save'))}
        data-testid="load-test-saved-save"
      >
        Save
      </Button>
      <MenuDropdown items={menuItems} placement="bottom-start" disabled={disabled}>
        <button type="button" className="icon-button" aria-label="Load test file menu" data-testid="load-test-saved-menu">
          <IconDots size={16} strokeWidth={1.5} />
        </button>
      </MenuDropdown>
    </div>
  );
};

export default SavedTestBar;
