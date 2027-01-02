import type { App } from '../app';
import type { ProjectSession } from '../project/session';
import type { Source } from './saver';
import { ThinProjects } from './thin';

/** What is saved of the project that is open in the app. */
export function projectSource(app: App, s: ProjectSession): Source {
  const thin = new ThinProjects(), art = () => s.images(app.library.userAssets());
  return {
    revision: () => s.revision + app.writing.count,
    unsaved: () => s.dirty || app.writing.unsaved,
    midway: () => app.midway,
    take(online, hurry) {
      const at = s.savePoint(), revision = this.revision();
      return { ...thin.take(s, art(), online, hurry), name: s.name, maps: s.maps.length, revision, done: () => s.markSaved(null, at) };
    },
    picture: (hash) => art().get(`user:${hash}`)?.bytes,
  };
}
