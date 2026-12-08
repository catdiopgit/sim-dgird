// Refonte GED, lot 1 : lecture et écriture du plan de classement et de son
// tableau de gestion au format du classeur de proposition
// feuille « Plan et tableau des âges ».
// exceljs est chargé à la demande pour ne pas alourdir l'application.
import type { Worksheet } from 'exceljs';
import {
  comparerDossiers,
  DESCRIPTIONS_POINT_DEPART,
  DESCRIPTIONS_SORT_PLAN,
  LIBELLES_POINT_DEPART,
  LIBELLES_SORT_PLAN,
  POINTS_DEPART,
  type GedDossier,
  type LignePlanImport,
  type SortFinalPlan,
} from '../../services/ged/dossiers';

export const NOM_FEUILLE_PLAN = 'Plan et tableau des âges';

type Champ = Exclude<keyof LignePlanImport, 'ligne'>;

// En-têtes reconnus (début du libellé, sans accents ni casse).
const ENTETES: Array<[Champ, string[]]> = [
  ['code', ['code']],
  ['niveau', ['niveau']],
  ['intitule', ['intitule', 'libelle']],
  ['exemples', ['exemples']],
  ['serviceProducteur', ['service producteur', 'service']],
  ['ageCourant', ['age courant', 'duree courante']],
  ['ageIntermediaire', ['age intermediaire', 'duree intermediaire']],
  ['pointDepart', ['point de depart']],
  ['sortFinal', ['sort final']],
  ['observations', ['observations']],
];

function normaliser(v: unknown): string {
  return String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// Valeur affichée d'une cellule exceljs (formule, texte enrichi, lien).
function valeur(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    const o = v as { result?: unknown; richText?: Array<{ text: string }>; text?: unknown; error?: unknown };
    if ('result' in o) return valeur(o.result);
    if (Array.isArray(o.richText)) return o.richText.map((r) => r.text).join('');
    if ('text' in o) return valeur(o.text);
    if ('error' in o) return null;
  }
  return v;
}

function trouverFeuille(feuilles: Worksheet[]): { feuille: Worksheet; colonnes: Map<Champ, number> } | null {
  const candidates = [...feuilles].sort((a, b) => Number(b.name === NOM_FEUILLE_PLAN) - Number(a.name === NOM_FEUILLE_PLAN));
  for (const feuille of candidates) {
    const colonnes = new Map<Champ, number>();
    feuille.getRow(1).eachCell({ includeEmpty: false }, (cellule, col) => {
      const entete = normaliser(valeur(cellule.value));
      for (const [champ, debuts] of ENTETES) {
        if (!colonnes.has(champ) && debuts.some((d) => entete.startsWith(d))) {
          colonnes.set(champ, col);
          break;
        }
      }
    });
    if (colonnes.has('code') && colonnes.has('intitule') && colonnes.has('niveau')) return { feuille, colonnes };
  }
  return null;
}

// Lit le classeur et renvoie ses lignes brutes : le serveur fait le contrôle.
export async function lireClasseurPlan(fichier: File): Promise<LignePlanImport[]> {
  const { Workbook } = await import('exceljs');
  const classeur = new Workbook();
  try {
    await classeur.xlsx.load(await fichier.arrayBuffer());
  } catch {
    throw new Error('Fichier illisible : choisissez un classeur Excel (.xlsx).');
  }
  const trouve = trouverFeuille(classeur.worksheets);
  if (!trouve) {
    throw new Error(
      `Aucune feuille avec les colonnes Code, Niveau et Intitulé. Utilisez la feuille « ${NOM_FEUILLE_PLAN} » du modèle (bouton « Exporter »).`,
    );
  }
  const { feuille, colonnes } = trouve;
  const lignes: LignePlanImport[] = [];
  feuille.eachRow({ includeEmpty: false }, (row, numero) => {
    if (numero === 1) return;
    const ligne = { ligne: numero } as LignePlanImport;
    let remplie = false;
    for (const [champ] of ENTETES) {
      const col = colonnes.get(champ);
      const v = col ? valeur(row.getCell(col).value) : null;
      ligne[champ] = typeof v === 'string' ? v.trim() : v;
      if (v !== null && String(v).trim() !== '') remplie = true;
    }
    if (remplie) lignes.push(ligne);
  });
  return lignes;
}

const BLEU = 'FF1F3864';
const FONT = { name: 'Arial', size: 10 };

// Exporte le plan au même format, pour le faire relire ou corriger hors du SIM
// puis le réimporter.
export async function exporterPlanExcel(dossiers: GedDossier[], nomFichier: string): Promise<void> {
  const { Workbook } = await import('exceljs');
  const plan = dossiers;
  const enfants = new Map<string | null, GedDossier[]>();
  for (const d of plan) {
    const liste = enfants.get(d.parent_dossier_id) ?? [];
    liste.push(d);
    enfants.set(d.parent_dossier_id, liste);
  }
  for (const l of enfants.values()) l.sort(comparerDossiers);
  const ordonnes: Array<{ d: GedDossier; profondeur: number }> = [];
  const parcourir = (parentId: string | null, profondeur: number) => {
    for (const d of enfants.get(parentId) ?? []) {
      ordonnes.push({ d, profondeur });
      parcourir(d.id, profondeur + 1);
    }
  };
  parcourir(null, 0);
  const profondeurMax = Math.max(0, ...ordonnes.map((o) => o.profondeur));
  const NOMS_NIVEAUX: Record<number, string[]> = {
    0: ['Série'],
    1: ['Série', 'Rubrique'],
    2: ['Série', 'Sous-série', 'Rubrique'],
    3: ['Série', 'Sous-série', 'Rubrique', 'Sous-rubrique'],
  };
  const niveau = (p: number) => NOMS_NIVEAUX[profondeurMax]?.[p] ?? String(p + 1);

  const classeur = new Workbook();
  classeur.creator = 'SIM DGIRD';
  classeur.title = 'Plan de classement et tableau de gestion des âges';

  const lm = classeur.addWorksheet('Lisez-moi', { views: [{ showGridLines: false }] });
  lm.getColumn(1).width = 120;
  const lisezMoi: Array<[string, 'titre' | 'h' | '']> = [
    ['Plan de classement et tableau de gestion des âges', 'titre'],
    [`Exporté du SIM le ${new Date().toLocaleDateString('fr-FR')}.`, ''],
    ['', ''],
    ['Comment le modifier', 'h'],
    ["Une ligne par série ou rubrique ; le niveau (Série, Sous-série, Rubrique) donne la place dans l'arborescence : une ligne appartient à la ligne précédente de niveau supérieur.", ''],
    ['Le code identifie la rubrique : le changer revient à supprimer la rubrique et à en créer une autre.', ''],
    ["La règle de conservation tient en quatre cellules qui vont ensemble : âge courant, âge intermédiaire (années entières), point de départ et sort final (C, T ou D). Laissées vides, la rubrique hérite de la règle de son parent.", ''],
    ['La durée totale se calcule seule. Choisir le point de départ et le sort final dans la liste déroulante.', ''],
    ['', ''],
    ["Réimport dans le SIM (administrateur)", 'h'],
    ["Le SIM contrôle tout le fichier avant d'importer quoi que ce soit et affiche les anomalies ligne par ligne. Une rubrique absente du fichier est supprimée, sauf si elle est déjà utilisée : l'import est alors refusé.", ''],
  ];
  for (const [t, style] of lisezMoi) {
    const c = lm.addRow([t]).getCell(1);
    c.alignment = { wrapText: true, vertical: 'top' };
    c.font = style === 'titre' ? { ...FONT, size: 14, bold: true, color: { argb: BLEU } } : style === 'h' ? { ...FONT, size: 11, bold: true, color: { argb: BLEU } } : FONT;
  }

  const ws = classeur.addWorksheet(NOM_FEUILLE_PLAN, { views: [{ state: 'frozen', ySplit: 1, xSplit: 3 }] });
  ws.columns = [
    { header: 'Code', width: 12 },
    { header: 'Niveau', width: 11 },
    { header: 'Intitulé', width: 42 },
    { header: 'Exemples de documents', width: 50 },
    { header: 'Service producteur (indicatif)', width: 22 },
    { header: 'Âge courant (années)', width: 12 },
    { header: 'Âge intermédiaire (années)', width: 13 },
    { header: 'Durée totale (années)', width: 11 },
    { header: 'Point de départ', width: 19 },
    { header: 'Sort final (C, T, D)', width: 10 },
    { header: 'Observations', width: 60 },
  ];
  const entete = ws.getRow(1);
  entete.font = { ...FONT, bold: true, color: { argb: 'FFFFFFFF' } };
  entete.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' };
  entete.height = 42;
  entete.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLEU } };
  });

  const bord = { style: 'thin' as const, color: { argb: 'FFBFBFBF' } };
  const jaune = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFFFF2CC' } };
  const bleuClair = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFD9E2F3' } };
  const n0 = POINTS_DEPART.length + 1;
  ordonnes.forEach(({ d, profondeur }, i) => {
    const n = i + 2;
    const row = ws.getRow(n);
    const avecRegle = d.age_courant != null;
    row.values = [
      d.code,
      niveau(profondeur),
      d.libelle,
      d.exemples ?? '',
      d.service_producteur ?? '',
      d.age_courant ?? '',
      d.age_intermediaire ?? '',
      { formula: `IF(OR(F${n}="",G${n}=""),"",F${n}+G${n})`, result: avecRegle ? (d.age_courant ?? 0) + (d.age_intermediaire ?? 0) : '' },
      d.point_depart ? LIBELLES_POINT_DEPART[d.point_depart] : '',
      d.sort_final ?? '',
      d.observations ?? '',
    ];
    for (let col = 1; col <= 11; col++) {
      const c = row.getCell(col);
      c.font = profondeur === 0 ? { ...FONT, bold: true } : FONT;
      c.border = { top: bord, bottom: bord, left: bord, right: bord };
      c.alignment = { wrapText: true, vertical: 'top', horizontal: [2, 6, 7, 8, 10].includes(col) ? 'center' : 'left' };
      if (profondeur === 0) c.fill = bleuClair;
      else if ([6, 7, 9, 10, 11].includes(col)) c.fill = jaune;
    }
    ws.getCell(`F${n}`).dataValidation = ws.getCell(`G${n}`).dataValidation = {
      type: 'whole', operator: 'between', formulae: [0, 100], allowBlank: true, showErrorMessage: true,
      errorTitle: 'Durée', error: "Saisir un nombre entier d'années entre 0 et 100.",
    };
    ws.getCell(`I${n}`).dataValidation = {
      type: 'list', formulae: [`Listes!$A$2:$A$${n0}`], allowBlank: true, showErrorMessage: true, error: 'Choisir un point de départ dans la liste.',
    };
    ws.getCell(`J${n}`).dataValidation = {
      type: 'list', formulae: ['"C,T,D"'], allowBlank: true, showErrorMessage: true, error: 'Choisir C, T ou D.',
    };
  });
  ws.autoFilter = { from: 'A1', to: `K${Math.max(2, ordonnes.length + 1)}` };

  const li = classeur.addWorksheet('Listes');
  li.columns = [{ width: 22 }, { width: 90 }, { width: 3 }, { width: 10 }, { width: 26 }, { width: 80 }];
  li.getRow(1).values = ['Point de départ', 'Signification', '', 'Sort final', 'Libellé', 'Signification'];
  li.getRow(1).font = { ...FONT, bold: true, color: { argb: 'FFFFFFFF' } };
  for (const col of [1, 2, 4, 5, 6]) li.getRow(1).getCell(col).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLEU } };
  POINTS_DEPART.forEach((p, i) => {
    const r = li.getRow(i + 2);
    r.getCell(1).value = LIBELLES_POINT_DEPART[p];
    r.getCell(2).value = DESCRIPTIONS_POINT_DEPART[p];
  });
  (['C', 'T', 'D'] as SortFinalPlan[]).forEach((s, i) => {
    const r = li.getRow(i + 2);
    r.getCell(4).value = s;
    r.getCell(5).value = LIBELLES_SORT_PLAN[s];
    r.getCell(6).value = DESCRIPTIONS_SORT_PLAN[s];
  });

  classeur.views = [{ x: 0, y: 0, width: 10000, height: 20000, firstSheet: 0, activeTab: 1, visibility: 'visible' }];
  const tampon = await classeur.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([tampon], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const lien = document.createElement('a');
  lien.href = url;
  lien.download = nomFichier;
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
