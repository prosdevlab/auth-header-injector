import { Switch } from '@/components/ui/switch';
import { statusLine } from '../utils/ruleText';

interface PanelHeaderProps {
  on: boolean;
  enabledRules: number;
  allRules: number;
  disabled?: boolean;
  onToggle: (on: boolean) => void;
}

/**
 * The panel's header: whether Auth HI! is on, what it's doing, and the switch. Chrome's side panel already
 * shows the icon and name above it, so the title is for screen readers only.
 */
export function PanelHeader({ on, enabledRules, allRules, disabled, onToggle }: PanelHeaderProps) {
  return (
    <header className="flex items-center gap-3 border-b border-outline-variant bg-surface px-4 py-3">
      <h1 className="sr-only">Auth HI!</h1>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm font-semibold">{on ? 'On' : 'Off'}</span>
        <span className="text-xs text-on-surface-variant">
          {statusLine(on, enabledRules, allRules)}
        </span>
      </div>
      <Switch
        aria-label="Auth HI!"
        checked={on}
        onCheckedChange={onToggle}
        {...(disabled === undefined ? {} : { disabled })}
      />
    </header>
  );
}
