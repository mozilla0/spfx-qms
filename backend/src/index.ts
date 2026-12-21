/**
 * QMS-Backend (Azure Functions, Node.js, Programmiermodell v4).
 *
 * HTTP (POST, Bearer-Token der angemeldeten Person aus SPFx/AadHttpClient):
 *   /api/health              Verbindungstest (Einrichtung → Backend)
 *   /api/approvals/submit    Zur Freigabe einreichen
 *   /api/approvals/decide    Genehmigen / Ablehnen
 *   /api/approvals/withdraw  Antrag zurückziehen
 *   /api/acks/confirm        Lesebestätigung
 *   /api/reminders/run       Erinnerungen sofort senden (nur Site-Besitzer)
 * Timer:
 *   qmsReminders             täglich (QMS_REMINDER_SCHEDULE) für alle Sites aus QMS_SITE_URLS
 */
import { app, HttpRequest, HttpResponseInit, InvocationContext, Timer } from '@azure/functions';
import { DefaultAzureCredential, TokenCredential } from '@azure/identity';
import { authenticate, ICaller } from './auth';
import { allowedSite, IBackendConfig, loadConfig } from './config';
import { Mailer } from './mail';
import { sendReminders } from './reminders';
import { hasPermission, ISpUser, Json, PermissionKind, SharePointClient } from './sharepoint';
import { confirmRead, decide, IWorkflowContext, safeLink, submit, withdraw } from './workflow';
import { isWorkflowError, QmsWorkflowErrorCode, workflowError } from '../../src/common/core/workflowRules';

let credential: TokenCredential | undefined;
function getCredential(): TokenCredential {
  if (!credential) {
    credential = new DefaultAzureCredential();
  }
  return credential;
}

const STATUS: Partial<Record<QmsWorkflowErrorCode, number>> = {
  unauthorized: 401,
  forbidden: 403,
  notFound: 404,
  noEditPermission: 403,
  notApprover: 403,
  notRequester: 403,
  ownRequest: 403,
  conflict: 409,
  alreadyPending: 409,
  notPending: 409
};

/** Fehler als { error: code, params } – der Client zeigt den Text aus seiner Sprachdatei. */
export function errorResponse(error: unknown, context: InvocationContext): HttpResponseInit {
  if (isWorkflowError(error)) {
    if (error.code === 'unauthorized' || error.code === 'forbidden') {
      context.warn(`${error.code}: ${error.params.detail || ''}`);
    }
    // Details zur Anmeldung nicht an den Client geben
    const params: Record<string, string> = error.code === 'unauthorized' ? {} : error.params;
    return { status: STATUS[error.code] || 400, jsonBody: { error: error.code, params } };
  }
  context.error(error);
  return { status: 500, jsonBody: { error: 'internal', params: {} } };
}

interface IRequestScope {
  config: IBackendConfig;
  caller: ICaller;
  body: Json;
  ctx: IWorkflowContext;
}

async function scope(request: HttpRequest, context: InvocationContext): Promise<IRequestScope> {
  const config: IBackendConfig = loadConfig();
  const caller: ICaller = await authenticate(request.headers.get('authorization'), config);
  let body: Json;
  try {
    body = (await request.json()) as Json;
  } catch {
    throw workflowError('invalidRequest');
  }
  if (!body || typeof body !== 'object') {
    throw workflowError('invalidRequest');
  }
  const siteUrl: string | undefined = allowedSite(config, body.siteUrl);
  if (!siteUrl) {
    throw workflowError('forbidden', { detail: String(body.siteUrl || '') });
  }
  const sp: SharePointClient = new SharePointClient(siteUrl, getCredential());
  const me: ISpUser = await sp.ensureUser(caller.upn);
  return {
    config, caller, body,
    ctx: { sp, me, config, mailer: new Mailer(getCredential(), config.senderMailbox), log: m => context.log(m) }
  };
}

function handler(run: (s: IRequestScope, context: InvocationContext) => Promise<unknown>) {
  return async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    try {
      const s: IRequestScope = await scope(request, context);
      return { status: 200, jsonBody: await run(s, context) };
    } catch (e) {
      return errorResponse(e, context);
    }
  };
}

app.http('health', {
  methods: ['POST'], authLevel: 'anonymous', route: 'health',
  handler: handler(async s => ({ version: s.config.version, mailSender: !!s.config.senderMailbox, user: s.ctx.me.title }))
});

app.http('approvalsSubmit', {
  methods: ['POST'], authLevel: 'anonymous', route: 'approvals/submit',
  handler: handler(s => submit(s.ctx, s.body))
});

app.http('approvalsDecide', {
  methods: ['POST'], authLevel: 'anonymous', route: 'approvals/decide',
  handler: handler(s => decide(s.ctx, s.body))
});

app.http('approvalsWithdraw', {
  methods: ['POST'], authLevel: 'anonymous', route: 'approvals/withdraw',
  handler: handler(s => withdraw(s.ctx, s.body))
});

app.http('acksConfirm', {
  methods: ['POST'], authLevel: 'anonymous', route: 'acks/confirm',
  handler: handler(s => confirmRead(s.ctx, s.body))
});

app.http('remindersRun', {
  methods: ['POST'], authLevel: 'anonymous', route: 'reminders/run',
  handler: handler(async (s, context) => {
    // Sofortversand nur für Personen, die die Site verwalten dürfen (wie «QMS Einrichtung»)
    if (!hasPermission(await s.ctx.sp.webPermissions(s.ctx.me.loginName), PermissionKind.ManageLists)) {
      throw workflowError('forbidden', { detail: 'manage lists required' });
    }
    const horizon: number = parseInt(String(s.body.horizonDays || ''), 10);
    return sendReminders(s.ctx.sp, s.config, s.ctx.mailer, {
      horizonDays: isNaN(horizon) ? undefined : Math.min(Math.max(horizon, 1), 365),
      tasksPageUrl: safeLink(s.ctx.sp, s.body.tasksPageUrl, `${s.ctx.sp.siteUrl}/${s.config.tasksPage}`)
    }, m => context.log(m));
  })
});

app.timer('qmsReminders', {
  schedule: '%QMS_REMINDER_SCHEDULE%',
  handler: async (_timer: Timer, context: InvocationContext): Promise<void> => {
    const config: IBackendConfig = loadConfig();
    const mailer: Mailer = new Mailer(getCredential(), config.senderMailbox);
    if (!mailer.enabled) {
      context.warn('QMS_SENDER_MAILBOX fehlt – keine Erinnerungen versendet.');
      return;
    }
    for (const siteUrl of config.siteUrls) {
      try {
        await sendReminders(new SharePointClient(siteUrl, getCredential()), config, mailer, {}, m => context.log(m));
      } catch (e) {
        context.error(`Erinnerungen für ${siteUrl} fehlgeschlagen`, e);
      }
    }
  }
});
