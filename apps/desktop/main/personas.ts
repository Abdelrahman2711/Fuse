import {
  DEFAULT_PERSONAS,
  FUSE_PERSONA_IDS,
  type FusePersonaConfig,
  type FusePersonasApi,
  PERSONA_NAME_MAX_LENGTH,
} from '@fuse/shared';
import type { Store } from './db/index.ts';
import { requireText } from './text.ts';

export function createPersonas(store: Store): FusePersonasApi {
  const list = async (): Promise<FusePersonaConfig[]> => {
    const names = store.listPersonaNames();
    return FUSE_PERSONA_IDS.map((id) => ({ ...DEFAULT_PERSONAS[id], customName: names.get(id) ?? DEFAULT_PERSONAS[id].defaultName }));
  };
  return {
    list,
    async rename({ id, customName }) {
      if (!FUSE_PERSONA_IDS.includes(id)) throw new Error('That persona does not exist.');
      // The name goes into one line of a prompt, so it is one line.
      const name = typeof customName === 'string' ? customName.replace(/[\s\p{Cc}]+/gu, ' ') : customName;
      store.renamePersona(id, requireText(name, 'The name', PERSONA_NAME_MAX_LENGTH));
      return list();
    },
    async resetNames() {
      store.resetPersonaNames();
      return list();
    },
  };
}
