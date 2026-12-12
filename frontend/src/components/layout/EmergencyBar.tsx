import React, { useState } from 'react';
import { OctagonAlert, PauseCircle, PlayCircle, Ban, XCircle, PowerOff } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { ConfirmModal } from '../common/ConfirmModal';
import { TRANSLATIONS } from '../../i18n/translations';
import { Badge, Button, toast } from '../ui';

export const EmergencyBar: React.FC = () => {
  const { riskConfig, refreshCoreData, language } = useAppStore();
  const [confirmExitAll, setConfirmExitAll] = useState(false);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const t = TRANSLATIONS[language];

  const isPaused = Boolean(riskConfig?.automation_paused);
  const entriesDisabled = Boolean(riskConfig?.new_entries_disabled);

  const runAction = async (path: string, label: string) => {
    setBusyPath(path);
    try {
      await apiRequest(path, { method: 'POST' });
      toast.success(label);
      await refreshCoreData();
    } catch (err: any) {
      toast.error(err.message || 'Emergency action failed.');
    } finally {
      setBusyPath(null);
    }
  };

  return (
    <div className="px-4 lg:px-6 py-2 border-b border-terminal-border bg-terminal-surface/70 flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <OctagonAlert className="w-4 h-4 text-warn shrink-0" />
        <span className="font-semibold text-terminal-fg">Emergency Controls</span>
        {isPaused && <Badge variant="warn">AUTOMATION PAUSED</Badge>}
        {entriesDisabled && <Badge variant="bear">NEW ENTRIES BLOCKED</Badge>}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          variant={isPaused ? 'success' : 'secondary'}
          loading={busyPath?.includes('emergency/pause')}
          leftIcon={isPaused ? <PlayCircle className="w-3.5 h-3.5" /> : <PauseCircle className="w-3.5 h-3.5 text-warn" />}
          onClick={() =>
            runAction(
              `/api/trading/emergency/pause?paused=${!isPaused}`,
              isPaused ? 'Automation resumed' : 'Automation paused (protective SL/Target active)'
            )
          }
        >
          <span className="sm:hidden">{isPaused ? 'Resume' : 'Pause'}</span>
          <span className="hidden sm:inline">{isPaused ? t.resumeAuto : t.pauseAuto}</span>
        </Button>

        <Button
          size="sm"
          variant="secondary"
          loading={busyPath?.includes('disable-entries')}
          leftIcon={<Ban className="w-3.5 h-3.5 text-warn" />}
          onClick={() =>
            runAction(
              `/api/trading/emergency/disable-entries?disabled=${!entriesDisabled}`,
              entriesDisabled ? 'New entries enabled' : 'New entries disabled'
            )
          }
        >
          <span className="sm:hidden">Entries</span>
          <span className="hidden sm:inline">{entriesDisabled ? 'Enable Entries' : t.disableEntries}</span>
        </Button>

        <Button
          size="sm"
          variant="secondary"
          loading={busyPath?.includes('cancel-all')}
          leftIcon={<XCircle className="w-3.5 h-3.5 text-terminal-muted" />}
          onClick={() => runAction('/api/trading/emergency/cancel-all', 'Pending orders cancelled')}
        >
          <span className="sm:hidden">Cancel</span>
          <span className="hidden sm:inline">{t.cancelPending}</span>
        </Button>

        <Button
          size="sm"
          variant="secondary"
          loading={busyPath?.includes('disable-all-strategies')}
          leftIcon={<PowerOff className="w-3.5 h-3.5 text-bear" />}
          onClick={() => runAction('/api/trading/emergency/disable-all-strategies', 'All strategies disabled')}
        >
          <span className="sm:hidden">Strategies</span>
          <span className="hidden sm:inline">Disable Strategies</span>
        </Button>

        <Button size="sm" variant="danger" onClick={() => setConfirmExitAll(true)}>
          <span className="sm:hidden">Exit</span>
          <span className="hidden sm:inline">{t.exitAll}</span>
        </Button>
      </div>

      <ConfirmModal
        open={confirmExitAll}
        danger
        title="Confirm Exit All Open Positions"
        description="This will immediately submit exit orders for all currently open positions in the active mode. Positions remain marked open until exit fills are confirmed."
        confirmLabel="Exit All Positions"
        onCancel={() => setConfirmExitAll(false)}
        onConfirm={() => {
          setConfirmExitAll(false);
          runAction('/api/trading/emergency/exit-all?confirm=true', 'Exit orders submitted for all open positions');
        }}
      />
    </div>
  );
};
