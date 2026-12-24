import {
  DEFAULT_PERSONAS,
  FUSE_PERSONA_IDS,
  type FusePersonaConfig,
  type FusePersonaId,
  type FusePersonasApi,
} from '@fuse/shared';
import { useCallback, useEffect, useState } from 'react';

/** The three personas under the names the user gave them. */
export function usePersonas(api: FusePersonasApi) {
  const [personas, setPersonas] = useState<FusePersonaConfig[]>(() => FUSE_PERSONA_IDS.map((id) => DEFAULT_PERSONAS[id]));

  useEffect(() => {
    api.list().then(setPersonas, () => {
      // The default names stay. A new name that cannot be saved is reported where it is typed.
    });
  }, [api]);

  const personaOf = useCallback(
    (id: FusePersonaId): FusePersonaConfig => personas.find((persona) => persona.id === id) ?? DEFAULT_PERSONAS[id],
    [personas],
  );

  return {
    personas,
    personaOf,
    rename: async (id: FusePersonaId, customName: string) => setPersonas(await api.rename({ id, customName })),
    resetNames: async () => setPersonas(await api.resetNames()),
  };
}
