import { IList } from '@pnp/sp/lists';
import { IFolder } from '@pnp/sp/folders';
import { QmsService } from '../QmsService';
import { IQmsCategory } from '../models';
import type { QmsLogger } from '../QmsProvisioner';
import { DEMO_GROUPS, DEMO_PROCESSES, DEMO_ROLES, DemoDocStatus } from './demoData';
import { DEMO_ACTIONS, DEMO_ASSETS, DEMO_AUDITS, DEMO_CHANCES, DEMO_INCIDENTS, DEMO_KPIS, DEMO_LEGAL, DEMO_RISKS, DEMO_SOA, DEMO_SUPPLIERS, DEMO_TRAININGS } from './demoIsms';
import { DOCTYPE_SHORT } from '../settings';
import { QmsListKey } from '../qmsSchema';
import { buildBpmnSvg } from './bpmnBuilder';
import { buildDemoFile } from './demoDocuments';
import { DEMO_MANIFEST_NAME, IDemoManifest } from './demoManifest';
import { parseProcessStatus } from '../core/status';

/**
 * Legt den Demodatensatz an bzw. entfernt ihn wieder.
 * Dieses Modul wird als eigener Chunk nur beim Klick in der Einrichtung geladen.
 * Alle angelegten Elemente werden in SiteAssets/qms-demodaten.json protokolliert,
 * damit das Entfernen ausschliesslich Demodaten trifft.
 */
export class QmsDemoSeeder {
  private readonly _svc: QmsService;

  public constructor(service: QmsService) {
    this._svc = service;
  }

  public async seed(log: QmsLogger): Promise<void> {
    const sp = this._svc.sp;
    const rolesList: IList = sp.web.getList(this._svc.listUrl('roles'));
    const groupsList: IList = sp.web.getList(this._svc.listUrl('groups'));
    const processList: IList = sp.web.getList(this._svc.listUrl('processes'));

    const existing: { Id: number }[] = await groupsList.items.select('Id').top(1)();
    if (existing.length > 0) {
      log('Prozessgruppen enthalten bereits Daten – Demodaten werden nicht angelegt.', 'warning');
      return;
    }

    QmsService.clearCache();
    const categories: IQmsCategory[] = await this._svc.getCategories();
    if (categories.length < 3) {
      throw new Error('Es sind keine drei Prozesskategorien vorhanden. Bitte zuerst die Einrichtung ausführen.');
    }
    const catValue = (index: number): string => {
      const c: IQmsCategory = categories[index];
      return c.key === c.label ? c.label : `${c.label}|${c.key};`;
    };
    const me: { Id: number } = await sp.web.currentUser.select('Id')();
    const manifest: IDemoManifest = { created: new Date().toISOString(), roles: [], groups: [], processes: [], files: [], items: {}, soa: [] };
    const track = (key: string, id: number): void => { (manifest.items![key] = manifest.items![key] || []).push(id); };

    try {
      // Rollen
      const roleIds: Record<string, number> = {};
      for (const role of DEMO_ROLES) {
        const item: { Id: number } = await rolesList.items.add({
          Title: role.title,
          QmsRoleDescription: role.description,
          QmsRoleOwnersId: role.assignCurrentUser ? [me.Id] : []
        });
        roleIds[role.title] = item.Id;
        manifest.roles.push(item.Id);
      }
      log(`${DEMO_ROLES.length} Rollen angelegt.`, 'success');

      // Prozessgruppen (Kategorie über ValidateUpdate, damit auch Managed Metadata funktioniert)
      const groupIds: Record<string, number> = {};
      for (let i = 0; i < DEMO_GROUPS.length; i++) {
        const g = DEMO_GROUPS[i];
        const id: number = await addValidated(groupsList, this._svc.listUrl('groups'), {
          Title: g.title,
          QmsCategory: catValue(g.category),
          QmsGroupOrder: String(i + 1),
          QmsGroupRole: String(roleIds[g.role]),
          QmsGroupDescription: g.description
        });
        groupIds[g.title] = id;
        manifest.groups.push(id);
      }
      log(`${DEMO_GROUPS.length} Prozessgruppen angelegt.`, 'success');

      // Prozesse (übergeordnete Prozesse stehen in den Demodaten immer vor ihren Sub-Prozessen)
      const processIds: Record<string, number> = {};
      const orderIn: Record<string, number> = {};
      const now: Date = new Date();
      const monthsFromNow = (m: number): string => new Date(now.getFullYear(), now.getMonth() + m, 15, 12).toISOString();
      for (const p of DEMO_PROCESSES) {
        const orderKey: string = p.parent ? `sub:${p.parent}` : `grp:${p.group}`;
        orderIn[orderKey] = (orderIn[orderKey] || 0) + 1;
        const item: { Id: number } = await processList.items.add({
          Title: p.title,
          QmsProcessKey: p.key,
          QmsDescription: p.description,
          QmsProcessGroupId: groupIds[p.group],
          QmsParentProcessId: p.parent ? processIds[p.parent] : null,
          QmsRoleId: roleIds[p.role],
          QmsProcessOwnerId: p.ownerIsCurrentUser ? me.Id : null,
          QmsProcessOrder: orderIn[orderKey],
          QmsStatus: parseProcessStatus(p.status),
          QmsVersion: p.version,
          QmsValidFrom: monthsFromNow(-8),
          QmsNextReview: monthsFromNow(p.reviewInMonths),
          QmsInput: p.input || null,
          QmsOutput: p.output || null,
          QmsKpi: p.kpi || null,
          QmsNormReference: p.norm || null,
          QmsReviewInterval: 12,
          QmsApprovedById: p.status === 'Freigegeben' ? me.Id : null,
          QmsApprovedOn: p.status === 'Freigegeben' ? monthsFromNow(-2) : null,
          QmsResources: p.resources || null,
          QmsSipocSuppliers: p.suppliers || null,
          QmsSipocCustomers: p.customers || null,
          QmsConsultedRolesId: (p.consulted || []).map(r => roleIds[r]).filter(Boolean),
          QmsInformedRolesId: (p.informed || []).map(r => roleIds[r]).filter(Boolean)
        });
        processIds[p.title] = item.Id;
        manifest.processes.push(item.Id);
      }
      log(`${DEMO_PROCESSES.length} Prozesse angelegt (davon ${DEMO_PROCESSES.filter(p => p.parent).length} Sub-Prozesse).`, 'success');

      // Diagramme und Dokumente (mit Verantwortlichen, Prüfdatum und Lesebestätigungspflicht)
      const libUrl: string = this._svc.listUrl('documents');
      let diagrams: number = 0;
      let documents: number = 0;
      const docIds: Record<string, number> = {};
      const numbers: Record<string, number> = {};
      const docNumber = (key: string, type: string): string => {
        const prefix: string = `${key}-${DOCTYPE_SHORT[type] || 'DOK'}-`;
        numbers[prefix] = (numbers[prefix] || 0) + 1;
        return `${prefix}${('00' + numbers[prefix]).slice(-3)}`;
      };
      const releasedDocs: { id: number; title: string }[] = [];
      for (const p of DEMO_PROCESSES) {
        const meta: Record<string, unknown> = {
          QmsDocProcessId: processIds[p.title],
          QmsDocRoleId: roleIds[p.role],
          QmsDocOwnerId: p.ownerIsCurrentUser ? me.Id : null,
          QmsNextReview: monthsFromNow(p.reviewInMonths),
          QmsReviewInterval: 12
        };
        if (p.diagram) {
          const name: string = `${p.title.replace(/[\\/:*?"<>|#%]/g, '').replace(/\s+/g, '-')}.svg`;
          const up = await this._upload(libUrl, name, buildBpmnSvg(p.diagram), { ...meta, QmsDocType: 'Diagramm', QmsDocNumber: docNumber(p.key, 'Diagramm') }, 'approved');
          manifest.files.push(up.url);
          releasedDocs.push({ id: up.id, title: name });
          diagrams++;
        }
        for (const doc of p.documents || []) {
          const file = buildDemoFile(p, doc);
          const up = await this._upload(libUrl, file.fileName, file.content, { ...meta, QmsDocType: doc.type, QmsRequiresAck: !!doc.ack,
            QmsDocNumber: doc.status === 'draft' ? null : docNumber(p.key, doc.type), QmsDocNorm: doc.norm || null }, doc.status);
          manifest.files.push(up.url);
          docIds[doc.name] = up.id;
          if (doc.status === 'approved') {
            releasedDocs.push({ id: up.id, title: doc.name });
          }
          documents++;
        }
      }
      log(`${diagrams} BPMN-Diagramme und ${documents} Dokumente hochgeladen (freigegeben, ausstehend und Entwurf gemischt).`, 'success');

      // Freigabeverlauf, offene Freigaben zum Ausprobieren und eine Lesebestätigung
      // Zweite Person für die Demo-Freigaben: eine andere Person der Site (Vier-Augen-Prinzip testbar)
      const audience = await this._svc.getAudience().catch(() => []);
      const other = audience.filter(p => p && p.id !== me.Id)[0];
      if (!other) {
        log('Keine weitere Person in den Mitglieder-/Besitzergruppen gefunden – die offenen Demo-Freigaben haben keine antragstellende Person.', 'warning');
      }
      const requesterId: number | null = other ? other.id : null;
      const approvals: IList = sp.web.getList(this._svc.listUrl('approvals'));
      const processPage: string = `${this._svc.webAbsoluteUrl}/SitePages/Prozess.aspx`;
      // Freigabenachweis für alle freigegebenen Prozesse und Dokumente – bewusst ohne «Offerte erstellen»,
      // damit das Cockpit die Plausibilitätsprüfung (Status ohne Freigabenachweis) zeigt.
      for (const p of DEMO_PROCESSES.filter(x => x.status === 'Freigegeben' && x.key !== 'OFFERTE')) {
        const item: { Id: number } = await approvals.items.add({
          Title: p.title, QmsApprovalTarget: 'process', QmsApprovalItemId: processIds[p.title],
          QmsApprovalItemUrl: `${processPage}?pid=${processIds[p.title]}`, QmsApprovalVersion: p.version, QmsApprovalStatus: 'approved',
          QmsApprovalRequesterId: me.Id, QmsApprovalApproversId: [requesterId || me.Id], QmsApprovalDecidedById: requesterId || me.Id,
          QmsApprovalDecidedOn: monthsFromNow(-2), QmsApprovalRequestComment: 'Jährliche Überprüfung (Demodaten)', QmsApprovalComment: 'Geprüft, keine Änderungen nötig.'
        });
        track('approvals', item.Id);
      }
      for (const doc of releasedDocs) {
        track('approvals', (await approvals.items.add({
          Title: doc.title, QmsApprovalTarget: 'document', QmsApprovalItemId: doc.id, QmsApprovalVersion: '1.0', QmsApprovalStatus: 'approved',
          QmsApprovalRequesterId: me.Id, QmsApprovalApproversId: [requesterId || me.Id], QmsApprovalDecidedById: requesterId || me.Id,
          QmsApprovalDecidedOn: monthsFromNow(-3), QmsApprovalComment: 'Freigegeben (Demodaten).'
        })).Id);
      }
      const pendingProcess: string = 'Bonität prüfen';
      track('approvals', (await approvals.items.add({
        Title: pendingProcess, QmsApprovalTarget: 'process', QmsApprovalItemId: processIds[pendingProcess],
        QmsApprovalItemUrl: `${processPage}?pid=${processIds[pendingProcess]}`, QmsApprovalVersion: '1.0', QmsApprovalStatus: 'pending',
        QmsApprovalRequesterId: requesterId, QmsApprovalApproversId: [me.Id], QmsApprovalRequestComment: 'Neue Kreditlimiten ergänzt (Demodaten).'
      })).Id);
      const pendingDoc: string = 'Prozessbeschreibung Kundenauftrag';
      if (docIds[pendingDoc]) {
        track('approvals', (await approvals.items.add({
          Title: pendingDoc, QmsApprovalTarget: 'document', QmsApprovalItemId: docIds[pendingDoc], QmsApprovalVersion: '1.0',
          QmsApprovalStatus: 'pending', QmsApprovalRequesterId: requesterId, QmsApprovalApproversId: [me.Id],
          QmsApprovalRequestComment: 'Bitte freigeben (Demodaten).'
        })).Id);
      }
      const ackDoc: string = 'Richtlinie Dokumentenlenkung';
      if (docIds[ackDoc]) {
        track('acks', (await sp.web.getList(this._svc.listUrl('acks')).items.add({
          Title: `${ackDoc} – Demodaten`, QmsAckDocId: docIds[ackDoc], QmsAckVersion: '1.0', QmsAckUserId: me.Id, QmsAckDate: new Date().toISOString()
        })).Id);
      }
      log('Freigabeverlauf, zwei offene Freigaben und eine Lesebestätigung angelegt.', 'success');

      await this._seedIsms(me.Id, processIds, track, manifest, log);
    } finally {
      // Auch bei einem Abbruch protokollieren, damit Teilbestände entfernt werden können.
      await this._writeManifest(manifest);
      QmsService.clearCache();
    }
  }

  public async remove(log: QmsLogger): Promise<void> {
    const sp = this._svc.sp;
    const folder: IFolder = await this._assetsFolder();
    let manifest: IDemoManifest;
    try {
      manifest = await folder.files.getByUrl(DEMO_MANIFEST_NAME).getJSON();
    } catch {
      log('Keine Protokolldatei der Demodaten gefunden – es wird nichts entfernt.', 'warning');
      return;
    }

    let removed: number = 0;
    let missing: number = 0;
    const recycle = async (action: () => Promise<unknown>): Promise<void> => {
      try {
        await action();
        removed++;
      } catch {
        missing++; // bereits gelöscht oder nicht mehr vorhanden
      }
    };

    // Register und Workflow-Einträge (abhängige zuerst)
    const order: string[] = ['acks', 'approvals', 'actions', 'kpis', 'risks', 'audits', 'reviews', 'assets', 'suppliers', 'incidents', 'legal', 'trainings'];
    for (const key of order) {
      const ids: number[] = (manifest.items || {})[key] || [];
      const target: IList = sp.web.getList(this._svc.listUrl(key as QmsListKey));
      for (const id of ids) {
        await recycle(() => target.items.getById(id).recycle());
      }
    }
    // Anwendbarkeitserklärung auf den Ausgangszustand zurücksetzen
    const soaList: IList = sp.web.getList(this._svc.listUrl('soa'));
    for (const id of manifest.soa || []) {
      try {
        await soaList.items.getById(id).update({
          QmsApplicable: 'Ja', QmsImplementation: 'Nicht umgesetzt', QmsJustification: null, QmsEvidence: null, QmsOwnerId: null
        });
      } catch {
        // Eintrag gelöscht
      }
    }
    if ((manifest.items && Object.keys(manifest.items).length) || (manifest.soa && manifest.soa.length)) {
      log('Register-Einträge entfernt und Anwendbarkeitserklärung zurückgesetzt.');
    }

    for (const url of manifest.files) {
      await recycle(() => sp.web.getFileByServerRelativePath(url).recycle());
    }
    log(`${manifest.files.length} Dokumente verarbeitet.`);
    const processList: IList = sp.web.getList(this._svc.listUrl('processes'));
    for (const id of manifest.processes.slice().reverse()) {
      await recycle(() => processList.items.getById(id).recycle());
    }
    log(`${manifest.processes.length} Prozesse verarbeitet.`);
    const groupsList: IList = sp.web.getList(this._svc.listUrl('groups'));
    for (const id of manifest.groups) {
      await recycle(() => groupsList.items.getById(id).recycle());
    }
    const rolesList: IList = sp.web.getList(this._svc.listUrl('roles'));
    for (const id of manifest.roles) {
      await recycle(() => rolesList.items.getById(id).recycle());
    }
    await folder.files.getByUrl(DEMO_MANIFEST_NAME).recycle();
    QmsService.clearCache();
    log(`Demodaten entfernt: ${removed} Elemente in den Papierkorb verschoben` +
      (missing > 0 ? `, ${missing} waren bereits gelöscht.` : '.'), 'success');
  }

  // ---------------------------------------------------------------------------

  /** ISMS-Register und Umsetzungsstand der Anwendbarkeitserklärung. */
  private async _seedIsms(
    meId: number,
    processIds: Record<string, number>,
    track: (key: string, id: number) => void,
    manifest: IDemoManifest,
    log: QmsLogger
  ): Promise<void> {
    const sp = this._svc.sp;
    const list = (key: QmsListKey): IList => sp.web.getList(this._svc.listUrl(key));
    const day = (d: number): string => { const t: Date = new Date(); t.setDate(t.getDate() + d); t.setHours(12, 0, 0, 0); return t.toISOString(); };
    const owner = (mine?: boolean): number | null => (mine ? meId : null);

    const assetIds: Record<string, number> = {};
    for (const a of DEMO_ASSETS) {
      const item: { Id: number } = await list('assets').items.add({
        Title: a.title, QmsAssetType: a.type, QmsClassification: a.classification, QmsConfidentiality: a.c, QmsIntegrity: a.i,
        QmsAvailability: a.a, QmsLocation: a.location, QmsOwnerId: owner(a.me)
      });
      assetIds[a.title] = item.Id;
      track('assets', item.Id);
    }
    const riskIds: Record<string, number> = {};
    for (const r of DEMO_RISKS.concat(DEMO_CHANCES)) {
      const item: { Id: number } = await list('risks').items.add({
        Title: r.title, QmsRiskType: r.type || 'Risiko', QmsRiskAssetId: r.asset ? assetIds[r.asset] : null, QmsRiskProcessId: r.process ? processIds[r.process] || null : null,
        QmsRiskThreat: r.threat, QmsLikelihood: r.l, QmsImpact: r.i, QmsTreatment: r.treatment, QmsControls: r.controls,
        QmsResidualLikelihood: r.rl ?? null, QmsResidualImpact: r.ri ?? null, QmsRegisterStatus: r.status,
        QmsNextReview: day(r.reviewDays), QmsOwnerId: owner(r.me)
      });
      riskIds[r.title] = item.Id;
      track('risks', item.Id);
    }
    for (const k of DEMO_KPIS) {
      track('kpis', (await list('kpis').items.add({
        Title: k.title, QmsKpiProcessId: processIds[k.process] || null, QmsKpiTarget: k.target, QmsKpiActual: k.actual ?? null,
        QmsKpiUnit: k.unit, QmsKpiDirection: k.lower ? 'Tiefer ist besser' : 'Höher ist besser', QmsKpiFrequency: k.frequency,
        QmsKpiMeasuredOn: k.measuredDays !== undefined ? day(k.measuredDays) : null, QmsOwnerId: owner(k.me), QmsKpiNote: k.note || null
      })).Id);
    }
    const auditIds: Record<string, number> = {};
    for (const a of DEMO_AUDITS) {
      const item: { Id: number } = await list('audits').items.add({
        Title: a.title, QmsAuditType: a.type, QmsAuditDate: day(a.days), QmsRegisterStatus: a.status, QmsAuditScope: a.scope,
        QmsAuditResult: a.result || null, QmsOwnerId: owner(a.me), QmsAuditProcessesId: a.processes.map(p => processIds[p]).filter(Boolean)
      });
      auditIds[a.title] = item.Id;
      track('audits', item.Id);
    }
    for (const a of DEMO_ACTIONS) {
      track('actions', (await list('actions').items.add({
        Title: a.title, QmsActionSource: a.source, QmsActionType: a.type, QmsActionCause: a.cause || null, QmsDueDate: day(a.dueDays),
        QmsRegisterStatus: a.status, QmsOwnerId: owner(a.me), QmsActionProcessId: a.process ? processIds[a.process] || null : null,
        QmsActionRiskId: a.risk ? riskIds[a.risk] || null : null, QmsActionAuditId: a.audit ? auditIds[a.audit] || null : null
      })).Id);
    }
    track('reviews', (await list('reviews').items.add({
      Title: 'Management-Review 2026', QmsReviewDate: day(-120), QmsRegisterStatus: 'Protokoll freigegeben', QmsParticipantsId: [meId],
      QmsReviewInputs: 'Auditergebnisse, Kennzahlen, Kundenzufriedenheit, Risikobewertung, Status Massnahmen',
      QmsReviewDecisions: 'ISMS-Zertifizierung 2027 anstreben; Phishing-Simulation einführen; Lieferantenbewertung um Sicherheitsfragen erweitern.'
    })).Id);
    track('reviews', (await list('reviews').items.add({
      Title: 'Management-Review 2027', QmsReviewDate: day(50), QmsRegisterStatus: 'Geplant', QmsParticipantsId: [meId]
    })).Id);
    for (const s of DEMO_SUPPLIERS) {
      track('suppliers', (await list('suppliers').items.add({
        Title: s.title, QmsSupplierService: s.service, QmsCriticality: s.criticality, QmsDataAccess: s.data, QmsCertifications: s.certs,
        QmsSupplierRating: s.rating, QmsNextReview: day(s.reviewDays), QmsOwnerId: owner(s.me)
      })).Id);
    }
    for (const i of DEMO_INCIDENTS) {
      track('incidents', (await list('incidents').items.add({
        Title: i.title, QmsIncidentDate: day(i.days), QmsSeverity: i.severity, QmsIncidentCategory: i.category, QmsDataBreach: i.breach,
        QmsRegisterStatus: i.status, QmsIncidentDescription: i.description, QmsIncidentMeasures: i.measures || null,
        QmsLessonsLearned: i.lessons || null, QmsOwnerId: owner(i.me)
      })).Id);
    }
    for (const l of DEMO_LEGAL) {
      track('legal', (await list('legal').items.add({
        Title: l.title, QmsLegalSource: l.source, QmsLegalType: l.type, QmsLegalRequirement: l.requirement, QmsRegisterStatus: l.status,
        QmsNextReview: day(l.reviewDays), QmsOwnerId: owner(l.me)
      })).Id);
    }
    for (const t of DEMO_TRAININGS) {
      track('trainings', (await list('trainings').items.add({
        Title: t.title, QmsTrainingTopic: t.topic, QmsTrainingDate: day(t.days), QmsNextReview: day(t.nextDays), QmsEvidence: t.evidence,
        QmsParticipantsId: [meId], QmsOwnerId: meId
      })).Id);
    }

    // Umsetzungsstand der Anwendbarkeitserklärung (Einträge stammen aus der Einrichtung)
    const soa: { Id: number; QmsControlId: string }[] = await list('soa').items.select('Id', 'QmsControlId').top(500)();
    const na: Record<string, string> = {};
    DEMO_SOA.notApplicable.forEach(([id, why]) => { na[id] = why; });
    for (const row of soa) {
      let update: Record<string, unknown> | undefined;
      if (na[row.QmsControlId]) {
        update = { QmsApplicable: 'Nein', QmsJustification: na[row.QmsControlId] };
      } else if (DEMO_SOA.done.indexOf(row.QmsControlId) >= 0) {
        update = { QmsImplementation: 'Umgesetzt', QmsJustification: 'Anforderung aus Risikobeurteilung und Kundenverträgen.', QmsOwnerId: meId };
      } else if (DEMO_SOA.partial.indexOf(row.QmsControlId) >= 0) {
        update = { QmsImplementation: 'Teilweise umgesetzt', QmsJustification: 'Anforderung aus Risikobeurteilung.' };
      }
      if (update) {
        await list('soa').items.getById(row.Id).update(update);
        manifest.soa!.push(row.Id);
      }
    }
    log(`ISMS-Register befüllt: ${DEMO_ASSETS.length} Informationswerte, ${DEMO_RISKS.length} Risiken, ${DEMO_CHANCES.length} Chancen, ${DEMO_KPIS.length} Kennzahlen, ${DEMO_ACTIONS.length} Massnahmen, ` +
      `${DEMO_AUDITS.length} Audits, 2 Reviews, ${DEMO_SUPPLIERS.length} Lieferanten, ${DEMO_INCIDENTS.length} Vorfälle, ` +
      `${DEMO_LEGAL.length} Anforderungen, ${DEMO_TRAININGS.length} Schulungen; SoA-Umsetzung für ${manifest.soa!.length} Massnahmen gesetzt.`, 'success');
  }

  private async _assetsFolder(): Promise<IFolder> {
    const list: IList = await this._svc.sp.web.lists.ensureSiteAssetsLibrary();
    return list.rootFolder;
  }

  private async _writeManifest(manifest: IDemoManifest): Promise<void> {
    const folder: IFolder = await this._assetsFolder();
    await folder.files.addUsingPath(DEMO_MANIFEST_NAME, JSON.stringify(manifest, undefined, 2), { Overwrite: true });
  }

  private async _upload(
    libUrl: string,
    name: string,
    content: string | ArrayBuffer,
    metadata: Record<string, unknown>,
    status: DemoDocStatus
  ): Promise<{ url: string; id: number }> {
    const sp = this._svc.sp;
    const info = await sp.web.getFolderByServerRelativePath(libUrl).files.addUsingPath(name, content, { Overwrite: true });
    const file = sp.web.getFileByServerRelativePath(info.ServerRelativeUrl);
    const item = await file.getItem<{ Id: number }>('Id');
    await item.update(metadata);
    if (status !== 'draft') {
      await file.publish('Demodaten');
      if (status === 'approved') {
        await file.approve('Demodaten');
      }
    }
    return { url: info.ServerRelativeUrl, id: item.Id };
  }
}

async function addValidated(list: IList, listUrl: string, values: Record<string, string>): Promise<number> {
  const formValues = Object.keys(values).map(k => ({ FieldName: k, FieldValue: values[k] }));
  const result = await list.addValidateUpdateItemUsingPath(formValues, listUrl);
  const failed = result.filter(r => r.HasException);
  if (failed.length > 0) {
    throw new Error(`${failed[0].FieldName}: ${failed[0].ErrorMessage}`);
  }
  const idField = result.filter(r => r.FieldName === 'Id')[0];
  return idField && idField.FieldValue ? parseInt(idField.FieldValue, 10) : 0;
}
