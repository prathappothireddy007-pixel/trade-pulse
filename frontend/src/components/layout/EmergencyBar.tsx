import React, { useState } from 'react';
import { OctagonAlert, PauseCircle, PlayCircle, Ban, XCircle, PowerOff } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { ConfirmModal } from '../common/ConfirmModal';
import { TRANSLATIONS } from '../../i18n/translations';

export const EmergencyBar: React.FC = () => {
  const { riskConfig, refreshCoreData, language } = useAppStore();
  const [confirmExitAll, setConfirmExitAll] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const t = TRANSLATIONS[language];

  const isPaused = Boolean(riskConfig?.automation_paused);
  const entriesDisabled = Boolean(riskConfig?.new_entries_disabled);

  const runAction = async (path: string, label: string) => {
    try {
      await apiRequest(path, { method: 'POST' });
      setStatusMsg(label);
      await refreshCoreData();
      setTimeout(() => setStatusMsg(null), 3500);
    } catch (err: any) {
      setStatusMsg(err.message);
    }
  };

  return (
    <div className="px-3 lg:px-5 py-2 border-b border-[#23304A] bg-[#0E1525] flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2 text-xs">
        <OctagonAlert className="w-4 h-4 text-amber-400" />
        <span className="font-semibold text-slate-200">Emergency Controls</span>
        {isPaused && (
          <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold">
            AUTOMATION PAUSED
          </span>
        )}
        {entriesDisabled && (
          <span className="px-2 py-0.5 rounded bg-red-500/20 text-red-300 font-semibold">
            NEW ENTRIES BLOCKED
          </span>
        )}
        {statusMsg && <span className="text-emerald-400 font-medium">{statusMsg}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          onClick={() =>
            runAction(
              `/api/trading/emergency/pause?paused=${!isPaused}`,
              isPaused ? 'Automation resumed' : 'Automation paused (protective SL/Target active)'
            )
          }
          className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border ${
            isPaused
              ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300 hover:bg-emerald-600/30'
              : 'bg-amber-600/20 border-amber-500/50 text-amber-300 hover:bg-amber-600/30'
          }`}
        >
          {isPaused ? <PlayCircle className="w-3.5 h-3.5" /> : <PauseCircle className="w-3.5 h-3.5" />}
          <span>{isPaused ? t.resumeAuto : t.pauseAuto}</span>
        </button>

        <button
          onClick={() =>
            runAction(
              `/api/trading/emergency/disable-entries?disabled=${!entriesDisabled}`,
              entriesDisabled ? 'New entries enabled' : 'New entries disabled'
            )
          }
          className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700"
        >
          <Ban className="w-3.5 h-3.5 text-amber-400" />
          <span>{entriesDisabled ? 'Enable Entries' : t.disableEntries}</span>
        </button>

        <button
          onClick={() => runAction('/api/trading/emergency/cancel-all', 'Pending orders cancelled')}
          className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700"
        >
          <XCircle className="w-3.5 h-3.5 text-slate-300" />
          <span>{t.cancelPending}</span>
        </button>

        <button
          onClick={() => runAction('/api/trading/emergency/disable-all-strategies', 'All strategies disabled')}
          className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700"
        >
          <PowerOff className="w-3.5 h-3.5 text-red-400" />
          <span>Disable Strategies</span>
        </button>

        <button
          onClick={() => setConfirmExitAll(true)}
          className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-red-600 hover:bg-red-500 text-white"
        >
          <span>{t.exitAll}</span>
        </button>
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
