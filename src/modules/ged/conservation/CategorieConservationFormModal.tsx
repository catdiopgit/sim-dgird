import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { Champ } from '../../../components/form/champ';
import { FormDialog } from '../../../components/form/form-dialog';
import { Encart } from '../../../components/ui/encart';
import { Input, Textarea } from '../../../components/ui/input';
import { NativeSelect } from '../../../components/ui/native-select';
import { Switch } from '../../../components/ui/switch';
import { useCategorieConservationMutations } from '../../../hooks/ged/useConservation';
import { ariaErreur } from '../../../lib/form';
import type { CategorieConservation, SortFinal, TypeDua } from '../../../services/ged/conservation';
import { DESCRIPTIONS_SORT } from './format';

const schema = z
  .object({
    code: z.string().trim().min(1, 'Requis'),
    libelle: z.string().trim().min(1, 'Requis'),
    serie: z.string().optional(),
    contenu: z.string().optional(),
    sousSeries: z.string().optional(),
    typeDua: z.enum(['duree', 'validite']),
    duaAnnees: z.number().int().positive('Au moins 1 an').optional(),
    pointDepart: z.string().optional(),
    sortFinal: z.enum(['V', 'T', 'D']),
    observations: z.string().optional(),
    ordre: z.number().optional(),
    actif: z.boolean(),
    appliquerAuxDocuments: z.boolean(),
  })
  .refine((v) => v.typeDua === 'validite' || (v.duaAnnees ?? 0) > 0, { path: ['duaAnnees'], message: 'Indiquez la durée en années' });
type FormValues = z.infer<typeof schema>;

const DEFAUTS: FormValues = {
  code: '',
  libelle: '',
  serie: '',
  contenu: '',
  sousSeries: '',
  typeDua: 'duree',
  duaAnnees: 10,
  pointDepart: '',
  sortFinal: 'T',
  observations: '',
  ordre: 0,
  actif: true,
  appliquerAuxDocuments: true,
};

interface Props {
  open: boolean;
  categorie: CategorieConservation | null;
  series: string[];
  onClose: () => void;
}

// Une catégorie du tableau de gestion : DUA (durée en années ou « Validité »)
// et sort final. Le point de départ est indicatif — la DUA court toujours à
// partir de la date du document.
export function CategorieConservationFormModal({ open, categorie, series, onClose }: Props) {
  const { create, update } = useCategorieConservationMutations();
  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: DEFAUTS });

  useEffect(() => {
    if (!open) return;
    reset(
      categorie
        ? {
            code: categorie.code,
            libelle: categorie.libelle,
            serie: categorie.serie ?? '',
            contenu: categorie.contenu ?? '',
            sousSeries: categorie.sous_series ?? '',
            typeDua: categorie.type_dua,
            duaAnnees: categorie.dua_annees ?? undefined,
            pointDepart: categorie.point_depart ?? '',
            sortFinal: categorie.sort_final,
            observations: categorie.observations ?? '',
            ordre: categorie.ordre,
            actif: categorie.actif,
            appliquerAuxDocuments: true,
          }
        : DEFAUTS,
    );
  }, [open, categorie, reset]);

  const typeDua = watch('typeDua');
  const duaAnnees = watch('duaAnnees');
  const sortFinal = watch('sortFinal');
  const regleModifiee =
    categorie !== null &&
    (typeDua !== categorie.type_dua || (typeDua === 'duree' && duaAnnees !== categorie.dua_annees) || sortFinal !== categorie.sort_final);

  const onSubmit = (v: FormValues) => {
    const payload = {
      code: v.code,
      libelle: v.libelle,
      serie: v.serie || null,
      contenu: v.contenu || null,
      sous_series: v.sousSeries || null,
      type_dua: v.typeDua as TypeDua,
      dua_annees: v.typeDua === 'duree' ? (v.duaAnnees ?? null) : null,
      point_depart: v.pointDepart || null,
      sort_final: v.sortFinal as SortFinal,
      observations: v.observations || null,
      ordre: v.ordre ?? 0,
    };
    if (categorie) {
      update.mutate(
        { id: categorie.id, payload: { ...payload, actif: v.actif, appliquer_aux_documents: regleModifiee && v.appliquerAuxDocuments } },
        { onSuccess: onClose },
      );
    } else {
      create.mutate(payload, { onSuccess: onClose });
    }
  };

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      titre={categorie ? `Modifier la catégorie ${categorie.code}` : 'Nouvelle catégorie'}
      onSubmit={handleSubmit(onSubmit)}
      enCours={create.isPending || update.isPending}
      libelleValider={categorie ? 'Enregistrer' : 'Ajouter la catégorie'}
      largeur="lg"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[140px_1fr_100px]">
        <Champ label="Code" htmlFor="categorie-code" requis erreur={errors.code?.message}>
          <Input autoFocus className="font-mono" {...ariaErreur('categorie-code', errors.code)} {...register('code')} />
        </Champ>
        <Champ label="Série" htmlFor="categorie-serie">
          <Input id="categorie-serie" list="categorie-series" placeholder="Ex. RH — RESSOURCES HUMAINES" {...register('serie')} />
          <datalist id="categorie-series">
            {series.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Champ>
        <Champ label="Ordre" htmlFor="categorie-ordre">
          <Input id="categorie-ordre" type="number" step={1} {...register('ordre', { setValueAs: (x) => (x === '' ? 0 : Number(x)) })} />
        </Champ>
      </div>
      <Champ label="Catégorie (choix proposé aux utilisateurs)" htmlFor="categorie-libelle" requis erreur={errors.libelle?.message}>
        <Input {...ariaErreur('categorie-libelle', errors.libelle)} {...register('libelle')} />
      </Champ>
      <Champ label="Contenu" htmlFor="categorie-contenu">
        <Textarea id="categorie-contenu" rows={2} {...register('contenu')} />
      </Champ>
      <Champ label="Sous-séries du plan couvertes" htmlFor="categorie-sous-series">
        <Input id="categorie-sous-series" {...register('sousSeries')} />
      </Champ>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Champ label="DUA" htmlFor="categorie-type-dua" requis>
          <NativeSelect id="categorie-type-dua" {...register('typeDua')}>
            <option value="duree">Durée en années</option>
            <option value="validite">Validité</option>
          </NativeSelect>
        </Champ>
        {typeDua === 'duree' ? (
          <Champ label="Durée (années)" htmlFor="categorie-dua" requis erreur={errors.duaAnnees?.message}>
            <Input
              type="number"
              min={1}
              step={1}
              {...ariaErreur('categorie-dua', errors.duaAnnees)}
              {...register('duaAnnees', { setValueAs: (x) => (x === '' || x === null ? undefined : Number(x)) })}
            />
          </Champ>
        ) : (
          <div className="self-end pb-2 text-[12px] text-muted-foreground">
            L'échéance sera la date de fin de validité saisie par l'archiviste.
          </div>
        )}
        <Champ label="Sort final" htmlFor="categorie-sort" requis aide={DESCRIPTIONS_SORT[sortFinal]}>
          <NativeSelect id="categorie-sort" {...register('sortFinal')}>
            <option value="V">V — Versement</option>
            <option value="T">T — Tri</option>
            <option value="D">D — Destruction</option>
          </NativeSelect>
        </Champ>
      </div>
      <Champ
        label="Point de départ (indicatif)"
        htmlFor="categorie-point-depart"
        aide="Information reprise du tableau de gestion : dans le SIM, la DUA court à partir de la date du document."
      >
        <Input id="categorie-point-depart" {...register('pointDepart')} />
      </Champ>
      <Champ label="Observations" htmlFor="categorie-observations">
        <Textarea id="categorie-observations" rows={2} {...register('observations')} />
      </Champ>

      {categorie && (
        <div className="divide-y divide-border rounded-lg border border-border">
          <Controller
            name="actif"
            control={control}
            render={({ field }) => (
              <label htmlFor="categorie-actif" className="flex cursor-pointer items-center justify-between gap-4 px-4 py-3">
                <span>
                  <span className="block text-[14px] font-medium">Active</span>
                  <span className="block text-[12px] text-muted-foreground">
                    Une catégorie inactive n'est plus proposée au classement ; les documents déjà classés la conservent.
                  </span>
                </span>
                <Switch id="categorie-actif" checked={field.value} onCheckedChange={field.onChange} />
              </label>
            )}
          />
          {regleModifiee && (
            <Controller
              name="appliquerAuxDocuments"
              control={control}
              render={({ field }) => (
                <label htmlFor="categorie-appliquer" className="flex cursor-pointer items-center justify-between gap-4 px-4 py-3">
                  <span>
                    <span className="block text-[14px] font-medium">Appliquer aux documents déjà classés</span>
                    <span className="block text-[12px] text-muted-foreground">
                      Recalcule l'échéance et le sort des documents actifs de cette catégorie. Sinon, seuls les prochains
                      classements utilisent la nouvelle règle.
                    </span>
                  </span>
                  <Switch id="categorie-appliquer" checked={field.value} onCheckedChange={field.onChange} />
                </label>
              )}
            />
          )}
        </div>
      )}
      {regleModifiee && (
        <Encart variante="attention">La DUA ou le sort final change par rapport à la règle actuelle de cette catégorie.</Encart>
      )}
    </FormDialog>
  );
}
