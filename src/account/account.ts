import { WebPlatform } from '../platform/web';
import { EDITOR } from '../site';
import { AccountApi, type Me } from './api';
import { Copies, holdWindow } from './copies';

/** Who works here, and where their work goes. */
export interface Account {
  me: Me;
  api: AccountApi;
  copies: Copies;
}

/** Asks who is logged in. Rejects with an AccountError. */
export async function openAccount(): Promise<Account> {
  const me = await new AccountApi(null).me();
  return { me, api: new AccountApi(me.id, undefined, EDITOR), copies: new Copies(new WebPlatform(), me.id, holdWindow()) };
}
