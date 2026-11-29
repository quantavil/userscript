import { useState } from 'preact/hooks';
import { Icons } from './icons';

interface ConfirmDeleteButtonProps {
  disabled?: boolean;
  label?: string;
  confirmLabel?: string;
  iconOnly?: boolean;
  title?: string;
  onConfirm: () => void;
}

export function ConfirmDeleteButton({
  disabled = false,
  label = 'Delete',
  confirmLabel = 'Confirm?',
  iconOnly = false,
  title = 'Delete',
  onConfirm,
}: ConfirmDeleteButtonProps) {
  const [armed, setArmed] = useState(false);

  if (armed) {
    return (
      <span style="display:inline-flex;gap:4px;align-items:center;">
        <button
          type="button"
          class="mini-btn danger"
          disabled={disabled}
          onClick={() => {
            setArmed(false);
            onConfirm();
          }}
        >
          {confirmLabel}
        </button>
        <button type="button" class="mini-btn" disabled={disabled} onClick={() => setArmed(false)}>
          Cancel
        </button>
      </span>
    );
  }

  return (
    <button
      type="button"
      class={iconOnly ? 'mini-btn danger icon-only' : 'mini-btn danger'}
      disabled={disabled}
      title={title}
      onClick={() => setArmed(true)}
    >
      <Icons.Trash />
      {!iconOnly && label}
    </button>
  );
}
