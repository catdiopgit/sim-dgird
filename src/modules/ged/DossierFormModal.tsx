import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Champ } from '../../components/form/champ';
import { FormDialog } from '../../components/form/form-dialog';
import { Encart } from '../../components/ui/encart';
import { Input, Textarea } from '../../components/ui/input';
import { NativeSelect } from '../../components/ui/native-select';
import { Switch } from '../../components/ui/switch';
import { useCreerDossierGed, useImpactRegle, useModifierDossierGed } from '../../hooks/ged/useDossiers';
import { ariaErreur } from '../../lib/form';
import {
  DESCRIPTIONS_POINT_DEPART,
  LIBELLES_POINT_DEPART,
  LIBELLES_SORT_PLAN,
  POINTS_DEPART,
  regleDe,
  type GedDossier,
  type PointDepart,
  type RegleTroisAges,
  type SortFinalPlan,
} from '../../services/ged/dossiers';

const duree = /^\d{1,3}$/;
const schema = z
  .object({
    libelle: z.string().min(1, 'Requis'),
    code: z.string().trim().min(1, 'Requis').max(40, '40 caractères au maximum'),
    ordre: z.string().optional(),
    description: z.string().optional(),
    exemples: z.string().optional(),
    serviceProducteur: z.string().optional(),
    observations: z.string().optional(),
    reglePropre: z.boolean(),
    ageCourant: z.string(),
    ageIntermediaire: z.string(),
    pointDepart: z.string(),
    sortFinal: z.string(),
  })
  .superRefine((v, ctx) => {
    if (!v.reglePropre) return;
    const age = (champ: 'ageCourant' | 'ageIntermediaire') => {
      const x = v[champ].trim();
      if (!duree.test(x) || Number(x) > 100) ctx.addIssue({ code: 'custom', path: [champ], message: "Nombre entier d'années (0 à 100)" });
    };
    age('ageCourant');
    age('ageIntermediaire');
    if (!v.pointDepart) ctx.addIssue({ code: 'custom', path: ['pointDepart'], message: 'Requis' });
    if (!v.sortFinal) ctx.addIssue({ code: 'custom', path: ['sortFinal'], message: 'Requis' });
    if (v.sortFinal && v.sortFinal !== 'C' && Number(v.ageCourant) + Number(v.ageIntermediaire) === 0) {
      ctx.addIssue({ code: 'custom', path: ['ageIntermediaire'], message: 'Au moins un an avant un tri ou une destruction' });
    }
  });
type FormValues = z.infer<typeof schema>;

const VIDE: FormValues = {
  libelle: '',
  code: '',
  ordre: '',
  description: '',
  exemples: '',
  serviceProducteur: '',
  observations: '',
  reglePropre: false,
  ageCourant: '',
  ageIntermediaire: '',
  pointDepart: '',
  sortFinal: '',
};

interface Props {
  open: boolean;
  organisationId: string;
  // Dossier à renommer (édition) ; absent = création.
  dossier?: GedDossier | null;
  // Parent pré-rempli pour une création lancée depuis un nœud de l'arbre.
  parentDossierId?: string | null;
  onClose: () => void;
  // Notifié avec le dossier créé (pas en édition) — permet par exemple au
  // Classement documentaire de sélectionner immédiatement le nouveau dossier.
  onCree?: (dossier: GedDossier) => void;
  // v8.6 : code proposé à la création (suite logique des frères), modifiable.
  codePropose?: string;
}

export function DossierFormModal({ open, organisationId, dossier, parentDossierId, onClose, onCree, codePropose }: Props) {
  const creer = useCreerDossierGed(organisationId);
  const modifier = useModifierDossierGed(organisationId);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: VIDE,
  });

  useEffect(() => {
    if (open) {
      const regle = dossier ? regleDe(dossier) : null;
      reset({
        ...VIDE,
        libelle: dossier?.libelle ?? '',
        code: dossier?.code ?? codePropose ?? '',
        ordre: dossier ? String(dossier.ordre ?? '') : '',
        description: dossier?.description ?? '',
        exemples: dossier?.exemples ?? '',
        serviceProducteur: dossier?.service_producteur ?? '',
        observations: dossier?.observations ?? '',
        reglePropre: regle !== null,
        ageCourant: regle ? String(regle.ageCourant) : '',
        ageIntermediaire: regle ? String(regle.ageIntermediaire) : '',
        pointDepart: regle?.pointDepart ?? '',
        sortFinal: regle?.sortFinal ?? '',
      });
    }
  }, [open, dossier, reset, codePropose]);

  const reglePropre = watch('reglePropre');
  const pointChoisi = watch('pointDepart') as PointDepart | '';
  const total = Number(watch('ageCourant') || 0) + Number(watch('ageIntermediaire') || 0);

  // Refonte GED, lot 2 : la règle est lue en direct, donc la modifier déplace
  // les échéances des documents actifs qui en dépendent. On l'annonce avant
  // l'enregistrement.
  const impact = useImpactRegle(open && dossier ? dossier.id : null);
  const regleInitiale = dossier ? regleDe(dossier) : null;
  const ageCourantSaisi = watch('ageCourant');
  const ageIntermediaireSaisi = watch('ageIntermediaire');
  const sortSaisi = watch('sortFinal');
  const regleModifiee =
    Boolean(dossier) &&
    (reglePropre !== (regleInitiale !== null) ||
      (reglePropre &&
        regleInitiale !== null &&
        (Number(ageCourantSaisi) !== regleInitiale.ageCourant ||
          Number(ageIntermediaireSaisi) !== regleInitiale.ageIntermediaire ||
          pointChoisi !== regleInitiale.pointDepart ||
          sortSaisi !== regleInitiale.sortFinal)));

  const tableauGestion = (values: FormValues) => {
    const regle: RegleTroisAges | null = values.reglePropre
      ? {
          ageCourant: Number(values.ageCourant),
          ageIntermediaire: Number(values.ageIntermediaire),
          pointDepart: values.pointDepart as PointDepart,
          sortFinal: values.sortFinal as SortFinalPlan,
        }
      : null;
    return {
      p_exemples: values.exemples?.trim() || null,
      p_service_producteur: values.serviceProducteur?.trim() || null,
      p_observations: values.observations?.trim() || null,
      p_regle: regle,
    };
  };

  const codeVerrouille = Boolean(dossier?.verrouille);
  const ordre = (v: string | undefined) => (v && /^-?\d+$/.test(v.trim()) ? Number(v.trim()) : null);

  const enCours = creer.isPending || modifier.isPending;

  const onSubmit = (values: FormValues) => {
    if (dossier) {
      modifier.mutate(
        {
          p_dossier_id: dossier.id,
          p_code: codeVerrouille ? undefined : values.code,
          p_libelle: values.libelle,
          p_description: values.description || null,
          p_ordre: ordre(values.ordre),
          ...tableauGestion(values),
        },
        { onSuccess: () => onClose() },
      );
    } else {
      creer.mutate(
        {
          p_libelle: values.libelle,
          p_code: values.code,
          p_parent_dossier_id: parentDossierId ?? null,
          p_description: values.description || null,
          p_ordre: ordre(values.ordre),
          ...tableauGestion(values),
        },
        {
          onSuccess: (nouveauDossier) => {
            onCree?.(nouveauDossier);
            onClose();
          },
        },
      );
    }
  };

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      titre={dossier ? 'Modifier le dossier' : 'Nouveau dossier'}
      onSubmit={handleSubmit(onSubmit)}
      enCours={enCours}
      libelleValider={dossier ? 'Enregistrer' : 'Créer le dossier'}
      largeur="lg"
    >
      <Champ
        label="Code"
        htmlFor="dossier-code"
        requis
        aide={
          codeVerrouille
            ? 'Code verrouillé : ce dossier (ou un de ses sous-dossiers) contient des documents.'
            : 'Saisi librement (ex. A, CA, PM-I, A-I-01) ; unique dans le plan.'
        }
        erreur={errors.code?.message}
      >
        <Input
          autoFocus={!dossier}
          disabled={codeVerrouille}
          className="font-mono"
          {...ariaErreur('dossier-code', errors.code)}
          {...register('code')}
        />
      </Champ>
      <Champ label="Intitulé" htmlFor="dossier-libelle" requis erreur={errors.libelle?.message}>
        <Input autoFocus={Boolean(dossier)} {...ariaErreur('dossier-libelle', errors.libelle)} {...register('libelle')} />
      </Champ>
      <Champ label="Ordre d'affichage" htmlFor="dossier-ordre" aide="Position parmi les dossiers du même niveau (laisser vide : à la fin).">
        <Input id="dossier-ordre" inputMode="numeric" className="max-w-[140px]" {...register('ordre')} />
      </Champ>
      <Champ label="Description" htmlFor="dossier-description">
        <Textarea id="dossier-description" rows={2} {...register('description')} />
      </Champ>

      <fieldset className="space-y-4 rounded-lg border border-border p-4">
        <legend className="px-1 text-[13px] font-semibold">Tableau de gestion</legend>
        <Champ label="Exemples de documents" htmlFor="dossier-exemples">
          <Textarea id="dossier-exemples" rows={2} {...register('exemples')} />
        </Champ>
        <Champ label="Service producteur (indicatif)" htmlFor="dossier-service">
          <Input id="dossier-service" {...register('serviceProducteur')} />
        </Champ>
        <label className="flex cursor-pointer items-start gap-3">
          <Switch checked={reglePropre} onCheckedChange={(v) => setValue('reglePropre', v, { shouldValidate: false })} />
          <span className="text-[13px]">
            <span className="font-medium">Règle de conservation propre à cette rubrique</span>
            <span className="block text-muted-foreground">Sans règle propre, la rubrique hérite de celle de son parent.</span>
          </span>
        </label>
        {reglePropre && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Champ label="Âge courant (années)" htmlFor="dossier-age-courant" requis erreur={errors.ageCourant?.message}>
              <Input id="dossier-age-courant" inputMode="numeric" className="max-w-[120px]" {...register('ageCourant')} />
            </Champ>
            <Champ
              label="Âge intermédiaire (années)"
              htmlFor="dossier-age-intermediaire"
              requis
              aide={`Durée totale : ${total} an${total > 1 ? 's' : ''}`}
              erreur={errors.ageIntermediaire?.message}
            >
              <Input id="dossier-age-intermediaire" inputMode="numeric" className="max-w-[120px]" {...register('ageIntermediaire')} />
            </Champ>
            <Champ
              label="Point de départ"
              htmlFor="dossier-point-depart"
              requis
              aide={pointChoisi ? DESCRIPTIONS_POINT_DEPART[pointChoisi] : undefined}
              erreur={errors.pointDepart?.message}
            >
              <NativeSelect id="dossier-point-depart" {...register('pointDepart')}>
                <option value="">Choisir…</option>
                {POINTS_DEPART.map((p) => (
                  <option key={p} value={p}>
                    {LIBELLES_POINT_DEPART[p]}
                  </option>
                ))}
              </NativeSelect>
            </Champ>
            <Champ label="Sort final" htmlFor="dossier-sort-final" requis erreur={errors.sortFinal?.message}>
              <NativeSelect id="dossier-sort-final" {...register('sortFinal')}>
                <option value="">Choisir…</option>
                {(['C', 'T', 'D'] as SortFinalPlan[]).map((s) => (
                  <option key={s} value={s}>
                    {s} — {LIBELLES_SORT_PLAN[s]}
                  </option>
                ))}
              </NativeSelect>
            </Champ>
          </div>
        )}
        {regleModifiee && impact.data && (
          <Encart variante={impact.data.actifs > 0 ? 'attention' : 'info'}>
            {impact.data.actifs > 0 ? (
              <>
                <strong>{impact.data.actifs} document(s)</strong> en conservation active suivent cette règle : leurs échéances seront
                recalculées dès l'enregistrement.
              </>
            ) : (
              <>Aucun document en conservation active ne suit cette règle pour l'instant.</>
            )}
            {impact.data.figes > 0 && <> {impact.data.figes} document(s) dont le sort final est appliqué ne changent pas.</>}
          </Encart>
        )}
        <Champ label="Observations" htmlFor="dossier-observations">
          <Textarea id="dossier-observations" rows={2} {...register('observations')} />
        </Champ>
      </fieldset>
    </FormDialog>
  );
}
