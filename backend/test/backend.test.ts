import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet } from 'jose';
import { authenticate } from '../src/auth';
import { allowedSite, IBackendConfig, loadConfig } from '../src/config';
import { hasPermission, ISpUser, Json, odataString, SharePointClient } from '../src/sharepoint';
import { confirmRead, decide, IWorkflowContext, submit, withdraw } from '../src/workflow';
import { Mailer } from '../src/mail';
import { isWorkflowError, workflowError } from '../../src/common/core/workflowRules';
import { QmsListKey } from '../../src/common/qmsSchema';

const TENANT: string = '11111111-2222-3333-4444-555555555555';
const config: IBackendConfig = loadConfig({
  QMS_TENANT_ID: TENANT,
  QMS_API_AUDIENCE: 'api://qms-backend',
  QMS_SITE_URLS: 'https://contoso.sharepoint.com/sites/QMS/'
});

async function code(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (e) {
    return isWorkflowError(e) ? e.code : `other: ${(e as Error).message}`;
  }
}

// --- Konfiguration und Helfer -----------------------------------------------------

test('only configured sites are allowed', () => {
  assert.equal(allowedSite(config, 'https://contoso.sharepoint.com/sites/qms'), 'https://contoso.sharepoint.com/sites/qms');
  assert.equal(allowedSite(config, 'https://contoso.sharepoint.com/sites/other'), undefined);
  assert.equal(allowedSite(config, 'http://contoso.sharepoint.com/sites/qms'), undefined);
});

test('missing configuration is reported', () => {
  assert.throws(() => loadConfig({}), /QMS_TENANT_ID/);
});

test('permission bits (SP.BasePermissions)', () => {
  // Low = 0b101: ViewListItems (1) und EditListItems (3)
  assert.equal(hasPermission({ High: '0', Low: '5' }, 1), true);
  assert.equal(hasPermission({ High: '0', Low: '5' }, 3), true);
  assert.equal(hasPermission({ High: '0', Low: '5' }, 2), false);
  // ManageWeb = 31 → Bit 30
  assert.equal(hasPermission({ High: 0, Low: 2 ** 30 }, 31), true);
});

test('odata strings escape quotes', () => {
  assert.equal(decodeURIComponent(odataString("O'Brien")), "'O''Brien'");
});

// --- Token-Prüfung -------------------------------------------------------------------

async function tokenFactory(): Promise<{ sign: (claims: Record<string, unknown>, aud?: string, exp?: string) => Promise<string>; keys: ReturnType<typeof createLocalJWKSet> }> {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = await exportJWK(publicKey);
  jwk.kid = 'k1';
  jwk.alg = 'RS256';
  const keys = createLocalJWKSet({ keys: [jwk] });
  const sign = (claims: Record<string, unknown>, aud: string = 'api://qms-backend', exp: string = '1h'): Promise<string> =>
    new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(`https://sts.windows.net/${TENANT}/`)
      .setAudience(aud).setIssuedAt().setExpirationTime(exp).sign(privateKey);
  return { sign, keys };
}

test('accepts a delegated token of the tenant', async () => {
  const { sign, keys } = await tokenFactory();
  const token: string = await sign({ tid: TENANT, scp: 'user_impersonation', upn: 'anna@contoso.ch', oid: 'o1', name: 'Anna' });
  const caller = await authenticate(`Bearer ${token}`, config, keys);
  assert.equal(caller.upn, 'anna@contoso.ch');
});

test('rejects app tokens, foreign audiences, other tenants and expired tokens', async () => {
  const { sign, keys } = await tokenFactory();
  const appToken: string = await sign({ tid: TENANT, roles: ['Sites.Selected'], oid: 'o1' });
  assert.equal(await code(authenticate(`Bearer ${appToken}`, config, keys)), 'unauthorized');
  const otherAud: string = await sign({ tid: TENANT, scp: 'user_impersonation', upn: 'a@c.ch', oid: 'o1' }, 'api://other');
  assert.equal(await code(authenticate(`Bearer ${otherAud}`, config, keys)), 'unauthorized');
  const otherTenant: string = await sign({ tid: 'x', scp: 'user_impersonation', upn: 'a@c.ch', oid: 'o1' });
  assert.equal(await code(authenticate(`Bearer ${otherTenant}`, config, keys)), 'unauthorized');
  const expired: string = await sign({ tid: TENANT, scp: 'user_impersonation', upn: 'a@c.ch', oid: 'o1' }, 'api://qms-backend', '-10m');
  assert.equal(await code(authenticate(`Bearer ${expired}`, config, keys)), 'unauthorized');
  assert.equal(await code(authenticate(null, config, keys)), 'unauthorized');
});

// --- Workflow gegen eine SharePoint-Attrappe --------------------------------------------

const FULL = { High: '0', Low: String(0b111) };   // lesen, hinzufügen, bearbeiten
const READ = { High: '0', Low: '1' };

class FakeSp {
  public siteUrl: string = 'https://contoso.sharepoint.com/sites/qms';
  public webServerRelativeUrl: string = '/sites/qms';
  public lists: Record<string, Json[]> = {
    roles: [{ Id: 1, QmsRoleOwnersId: [10, 20] }],
    processes: [{ Id: 5, Title: 'Offerte erstellen', QmsVersion: '1.0', QmsRoleId: 1, QmsStatus: 'draft', QmsProcessOwnerId: 50, QmsProcessKey: 'OFFERTE' }],
    documents: [{ Id: 7, Title: 'Richtlinie', FileLeafRef: 'r.pdf', FileRef: '/sites/qms/Docs/r.pdf', QmsDocRoleId: 1,
      QmsRequiresAck: true, OData__ModerationStatus: 0, OData__UIVersionString: '3.0', QmsDocProcessId: 5, QmsDocType: 'Anleitung' }],
    approvals: [],
    acks: []
  };
  public perms: Record<string, { High: string; Low: string }> = {};
  public files: string[] = [];
  public etagConflict: boolean = false;

  public absoluteUrl(path: string): string { return `https://contoso.sharepoint.com${path}`; }
  public settings: Json = {};
  public async getItem(key: QmsListKey, id: number): Promise<Json | null> {
    const item = (this.lists[key] || []).filter(i => i.Id === id)[0];
    return item ? { ...item, 'odata.etag': '"1"' } : null;
  }
  public async getItemOptional(key: QmsListKey, id: number): Promise<Json | null> { return this.getItem(key, id); }
  public async get(): Promise<Json> { return this.settings; }
  public async query(key: QmsListKey, params: string): Promise<Json[]> {
    const m = params.match(/QmsApprovalItemId eq (\d+)/);
    const rows = this.lists[key] || [];
    return m ? rows.filter(r => r.QmsApprovalItemId === Number(m[1])) : rows;
  }
  public async addItem(key: QmsListKey, values: Json): Promise<Json> {
    const item = { Id: (this.lists[key].length + 1) * 100, ...values };
    this.lists[key].push(item);
    return item;
  }
  public async updateItem(key: QmsListKey, id: number, values: Json, etag?: string): Promise<void> {
    if (etag && this.etagConflict) { throw workflowError('conflict'); }
    const item = this.lists[key].filter(i => i.Id === id)[0];
    Object.assign(item, values);
  }
  public async validateUpdate(key: QmsListKey, id: number, values: { FieldName: string; FieldValue: string }[]): Promise<void> {
    const item = this.lists[key].filter(i => i.Id === id)[0];
    values.forEach(v => { item[v.FieldName] = v.FieldValue; });
  }
  public async itemPermissions(_key: QmsListKey, _id: number, login: string): Promise<{ High: string; Low: string }> {
    return this.perms[login] || READ;
  }
  public async fileAction(url: string, action: string): Promise<void> { this.files.push(`${action}:${url}`); }
  public async regionalSettings(): Promise<{ format: number; separator: string }> { return { format: 1, separator: '.' }; }
  public async userById(id: number): Promise<ISpUser> { return { id, title: `U${id}`, email: `u${id}@contoso.ch`, loginName: `l${id}` }; }
}

function ctx(sp: FakeSp, me: number): IWorkflowContext {
  return {
    sp: sp as unknown as SharePointClient,
    me: { id: me, title: `U${me}`, email: `u${me}@contoso.ch`, loginName: `l${me}` },
    config,
    mailer: new Mailer({ getToken: async () => null }, undefined),
    log: () => undefined
  };
}

test('four-eyes principle is enforced in the backend', async () => {
  const sp = new FakeSp();
  sp.perms = { l10: FULL };
  // Person ohne Bearbeitungsrechte darf nicht einreichen
  assert.equal(await code(submit(ctx(sp, 30), { target: 'process', itemId: 5 })), 'noEditPermission');

  await submit(ctx(sp, 10), { target: 'process', itemId: 5, comment: 'neu' });
  const approval = sp.lists.approvals[0];
  assert.deepEqual(approval.QmsApprovalApproversId, [20]);
  assert.equal(approval.QmsApprovalStatus, 'pending');
  assert.equal(sp.lists.processes[0].QmsStatus, 'review');
  assert.equal(await code(submit(ctx(sp, 10), { target: 'process', itemId: 5 })), 'alreadyPending');

  assert.equal(await code(decide(ctx(sp, 10), { approvalId: approval.Id, approve: true })), 'ownRequest');
  assert.equal(await code(decide(ctx(sp, 30), { approvalId: approval.Id, approve: true })), 'notApprover');
  assert.equal(await code(decide(ctx(sp, 20), { approvalId: approval.Id, approve: false, comment: ' ' })), 'commentRequired');

  await decide(ctx(sp, 20), { approvalId: approval.Id, approve: true });
  assert.equal(approval.QmsApprovalStatus, 'approved');
  assert.equal(approval.QmsApprovalDecidedById, 20);
  assert.equal(sp.lists.processes[0].QmsStatus, 'approved');
  assert.equal(sp.lists.processes[0].QmsApprovedById, 20);
  assert.equal(await code(decide(ctx(sp, 20), { approvalId: approval.Id, approve: true })), 'notPending');
});

test('approvers who left the role can no longer decide', async () => {
  const sp = new FakeSp();
  sp.perms = { l10: FULL };
  await submit(ctx(sp, 10), { target: 'process', itemId: 5 });
  sp.lists.roles[0].QmsRoleOwnersId = [10, 40];
  assert.equal(await code(decide(ctx(sp, 20), { approvalId: sp.lists.approvals[0].Id, approve: true })), 'notApprover');
});

test('concurrent decisions are rejected (ETag)', async () => {
  const sp = new FakeSp();
  sp.perms = { l10: FULL };
  await submit(ctx(sp, 10), { target: 'process', itemId: 5 });
  sp.etagConflict = true;
  assert.equal(await code(decide(ctx(sp, 20), { approvalId: sp.lists.approvals[0].Id, approve: true })), 'conflict');
  assert.equal(sp.lists.processes[0].QmsStatus, 'review');
});

test('documents: publish, approve via content approval, withdraw only by requester', async () => {
  const sp = new FakeSp();
  sp.perms = { l20: FULL };
  await submit(ctx(sp, 20), { target: 'document', itemId: 7, itemUrl: 'https://evil.example/x' });
  const approval = sp.lists.approvals[0];
  assert.equal(approval.QmsApprovalItemUrl, 'https://contoso.sharepoint.com/sites/qms/Docs/r.pdf'); // fremder Link verworfen
  assert.deepEqual(sp.files, ['publish:/sites/qms/Docs/r.pdf']);
  assert.equal(await code(withdraw(ctx(sp, 10), { approvalId: approval.Id })), 'notRequester');
  await decide(ctx(sp, 10), { approvalId: approval.Id, approve: false, comment: 'Kapitel 3 fehlt' });
  assert.equal(sp.files[1], 'deny:/sites/qms/Docs/r.pdf');
  assert.equal(approval.QmsApprovalStatus, 'rejected');
});

test('read confirmations: once per major version, only for released documents', async () => {
  const sp = new FakeSp();
  const result = await confirmRead(ctx(sp, 30), { docId: 7 });
  assert.equal(result.version, '3.0');
  await confirmRead(ctx(sp, 30), { docId: 7 });
  // Attrappe filtert nicht nach Person – die Bestätigung von Person 30 existiert schon
  assert.equal(sp.lists.acks.length, 1);
  sp.lists.documents[0].OData__ModerationStatus = 2;
  assert.equal(await code(confirmRead(ctx(sp, 31), { docId: 7 })), 'notReleased');
  sp.lists.documents[0].QmsRequiresAck = false;
  assert.equal(await code(confirmRead(ctx(sp, 31), { docId: 7 })), 'ackNotRequired');
  assert.equal(await code(confirmRead(ctx(sp, 31), { docId: 'x' })), 'invalidRequest');
});

test('two-stage approval: owner reviews, then a role owner (not reviewer, not requester) approves', async () => {
  const sp = new FakeSp();
  sp.settings = { approvalStages: 2 };
  sp.perms = { l10: FULL };
  await submit(ctx(sp, 10), { target: 'process', itemId: 5 });
  const review = sp.lists.approvals[0];
  assert.equal(review.QmsApprovalStage, 'review');
  assert.deepEqual(review.QmsApprovalApproversId, [50]);
  // Rolleninhaber 20 darf die Prüfung nicht übernehmen
  assert.equal(await code(decide(ctx(sp, 20), { approvalId: review.Id, approve: true })), 'notApprover');
  await decide(ctx(sp, 50), { approvalId: review.Id, approve: true, comment: 'passt' });
  assert.equal(review.QmsApprovalStatus, 'approved');
  assert.equal(sp.lists.processes[0].QmsStatus, 'review'); // noch nicht freigegeben
  const final = sp.lists.approvals[1];
  assert.equal(final.QmsApprovalStage, 'approval');
  assert.deepEqual(final.QmsApprovalApproversId, [20]);
  assert.equal(final.QmsApprovalRequesterId, 10);
  await decide(ctx(sp, 20), { approvalId: final.Id, approve: true });
  assert.equal(sp.lists.processes[0].QmsStatus, 'approved');
});

test('two-stage approval: reviewer who left the owner role can no longer review', async () => {
  const sp = new FakeSp();
  sp.settings = { approvalStages: 2 };
  sp.perms = { l10: FULL };
  await submit(ctx(sp, 10), { target: 'process', itemId: 5 });
  sp.lists.processes[0].QmsProcessOwnerId = 60;
  assert.equal(await code(decide(ctx(sp, 50), { approvalId: sp.lists.approvals[0].Id, approve: true })), 'notApprover');
});

test('document numbers are assigned on submission', async () => {
  const sp = new FakeSp();
  sp.perms = { l20: FULL };
  sp.lists.documents.push({ Id: 8, QmsDocNumber: 'OFFERTE-AA-004' });
  await submit(ctx(sp, 20), { target: 'document', itemId: 7 });
  assert.equal(sp.lists.documents[0].QmsDocNumber, 'OFFERTE-AA-005');
});
