import { AccountError } from './api';
import type { Account } from './start';
import type { AccountHome } from './home';

export interface LeaveNeeds {
  api: Pick<Account['api'], 'logout' | 'deleteAccount' | 'me'>;
  platform: Pick<Account['platform'], 'sendWaiting' | 'waiting' | 'hasCopies' | 'forget'>;
  windows: Pick<BroadcastChannel, 'postMessage'>;
  home: Pick<AccountHome, 'saveNow' | 'giveUp' | 'adopt'>;
  /** Whose it is. */
  account: string;
  /** Some work is only here: whether to log out all the same. */
  sure(): Promise<boolean>;
  toLogin(): void;
}

export interface Leave {
  /** False when the person stays. Rejects when it wasn't done: then nothing has changed. */
  logOut(everywhere?: boolean): Promise<boolean>;
  /** Rejects when the account is still there. */
  deleteAccount(name: string): Promise<void>;
  /** The account was deleted in another window. */
  gone(): Promise<void>;
}

const isKind = (e: unknown, kind: string) => e instanceof AccountError && e.kind === kind;

/** The ways out of the account, also with a project open. */
export function createLeave({ api, platform, windows, home, account, sure, toLogin }: LeaveNeeds): Leave {
  /** Ends the open project first: the page saves once more when it closes, and would leave a copy behind. */
  const clear = async () => {
    await home.giveUp();
    home.adopt(null);
    // The login has ended all the same: staying would show a project that nothing saves.
    await platform.forget().catch(() => {});
  };
  /** Runs `call`, which ends the login. Its answer may get lost on the way: the account knows whether it was done. */
  const done = async (call: () => Promise<void>) => {
    try {
      await call();
    } catch (e) {
      if (!isKind(e, 'offline') || !(await api.me().then(() => false, (now) => isKind(now, 'login')))) throw e;
    }
  };
  /** A deletion was sent and nothing is known of it. */
  let unsure = false;
  return {
    async logOut(everywhere = false) {
      const saved = await home.saveNow();
      await platform.sendWaiting();
      if ((!saved || (await platform.waiting()) || (await platform.hasCopies())) && !(await sure())) return false;
      await done(() => api.logout(everywhere)).catch((e) => { if (everywhere || !isKind(e, 'login')) throw e; });
      await clear();
      windows.postMessage('logout');
      toLogin();
      return true;
    },
    async deleteAccount(name) {
      try {
        await done(() => api.deleteAccount(name));
      } catch (e) {
        if (!unsure || !isKind(e, 'login')) {
          unsure = isKind(e, 'offline');
          throw e;
        }
      }
      await clear();
      windows.postMessage({ deleted: account });
      // For editors that were opened before they knew that word.
      windows.postMessage('logout');
      toLogin();
    },
    async gone() {
      await clear();
      toLogin();
    },
  };
}
