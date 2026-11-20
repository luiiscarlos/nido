import React from 'react';
import moment from 'moment';
import { RefreshCw } from 'lucide-react';
import { DatabaseStore, Folder, Rx, localized } from 'mailspring-exports';

// Nido: sidebar footer status (anotaciones: «Sincronizado hace 1 min» + ↻). The sync engine
// stamps each folder's localStatus.lastShallow (seconds) on every pass; the newest one is
// the last time mail was synced.
const newestSync = (folders: Folder[]) =>
  // lastShallow is written by mailsync but missing from Folder's localStatus type.
  Math.max(0, ...folders.map((f) => (f.localStatus as { lastShallow?: number })?.lastShallow || 0));

export default function SyncStatusLine() {
  const [lastSync, setLastSync] = React.useState(0);
  const [, setTick] = React.useState(0);

  React.useEffect(() => {
    const sub = Rx.Observable.fromQuery(DatabaseStore.findAll<Folder>(Folder)).subscribe(
      (folders: Folder[]) => setLastSync(newestSync(folders))
    );
    const timer = setInterval(() => setTick((t) => t + 1), 60 * 1000);
    return () => {
      sub.dispose();
      clearInterval(timer);
    };
  }, []);

  return (
    <div className="account-sidebar-sync" style={{ order: 3 }}>
      <span>
        {lastSync
          ? localized('Synced %@', moment.unix(lastSync).fromNow())
          : localized('Not synced yet')}
      </span>
      <button
        type="button"
        className="account-sidebar-sync-now"
        title={localized('Sync now')}
        aria-label={localized('Sync now')}
        onClick={() => AppEnv.mailsyncBridge.sendSyncMailNow()}
      >
        <RefreshCw size={14} strokeWidth={1.6} aria-hidden="true" />
      </button>
    </div>
  );
}
SyncStatusLine.displayName = 'SyncStatusLine';
