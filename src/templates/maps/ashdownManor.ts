import { MapBuilder } from '../builder';
import type { MapTemplate } from '../templates';

const W = 30, H = 22;

export const ashdownManor: MapTemplate = {
  id: 'ashdown-manor',
  name: 'Ashdown Manor',
  blurb: 'A furnished manor: great hall, kitchen, study, bedrooms and a forge in the yard.',
  width: W,
  height: H,
  build: () => {
    const b = new MapBuilder('Ashdown Manor', W, H, 'grass')
      .paint(20, 14, 28, 20, 'cobblestone')
      .paint(13, 14, 16, 22, 'cobblestone')
      // The great hall in the middle, with the bedrooms west of it and the study and kitchens east.
      .room(10, 2, 18, 13, { floor: 'flagstone' })
      .room(2, 2, 9, 7, { floor: 'wood-planks' })
      .room(2, 8, 9, 13, { floor: 'wood-planks' })
      .room(19, 2, 23, 7, { floor: 'wood-planks' })
      .room(24, 2, 27, 7, { floor: 'wood-planks' })
      .room(19, 8, 24, 13, { floor: 'flagstone' })
      .room(25, 8, 27, 13, { floor: 'flagstone' })
      .opening('door', 14.5, 14).opening('door', 10, 6.5).opening('door', 10, 11.5)
      .opening('door', 19, 6.5).opening('door', 19, 10.5).opening('door', 24.5, 8).opening('door', 25, 11.5).opening('door', 21.5, 14)
      .opening('window', 3.5, 2).opening('window', 2, 11.5).opening('window', 6.5, 14).opening('window', 12.5, 14).opening('window', 16.5, 14)
      .opening('window', 21.5, 2).opening('window', 28, 5.5).opening('window', 23.5, 14);

    // Rugs first, so that everything else stands on them.
    b.obj('carpet-runner', 14.5, 4.9).obj('round-rug', 11.9, 9).obj('large-rug', 6, 5.4).obj('large-rug', 6.3, 11.6).obj('round-rug', 21.5, 6.4);

    // Great hall: the throne at the head of a carpet, a banquet table, and a fire to sit by.
    b.obj('throne', 14.5, 2.8).obj('banner', 12.6, 2.7).obj('banner', 16.4, 2.7)
      .obj('hearth', 10.65, 9, 270).obj('armchair', 12.1, 8.15, 50).obj('armchair', 12.1, 9.85, 130)
      .obj('long-table', 14.5, 9.4, 90).obj('bench', 13.55, 8.4, 90).obj('bench', 13.55, 10.4, 90).obj('bench', 15.45, 8.4, 90).obj('bench', 15.45, 10.4, 90)
      .obj('bookshelf', 18.45, 8.4, 90).obj('statue', 18, 4.4).obj('statue', 11, 4.4)
      .obj('torch-stand', 10.6, 13.4).obj('torch-stand', 18.4, 13.4).obj('torch-stand', 10.6, 2.6).obj('torch-stand', 18.4, 2.6);

    // The lord's bedroom.
    b.obj('double-bed', 6, 3.2).obj('wardrobe', 2.65, 5.6, 270).obj('hearth', 8.8, 2.65)
      .obj('armchair', 8.8, 4.3, 180).obj('chest', 6, 4.75, 0, 0.8);

    // The guest bedroom.
    b.obj('bed', 2.8, 9.2).obj('bed', 4.4, 9.2).obj('wardrobe', 7.6, 8.65)
      .obj('round-table', 6.3, 11.6, 0, 0.75).obj('stool', 5.2, 11.6, 0, 0.75).obj('stool', 7.4, 11.6, 0, 0.75).obj('chest', 2.7, 13.3, 0, 0.9);

    // Study.
    b.obj('bookshelf', 20.1, 2.5).obj('bookshelf', 22.9, 2.5).obj('armchair', 21.5, 3.3).obj('desk', 21.5, 4.3)
      .obj('armchair', 22.6, 6.4, 90).obj('chest', 23.3, 7.4, 0, 0.8);

    // Servants' room.
    b.obj('bed', 24.7, 3.2).obj('bed', 26, 3.2).obj('bed', 27.3, 3.2).obj('table', 26, 5.4, 0, 0.9).obj('stool', 24.9, 5.4, 0, 0.75).obj('stool', 27.1, 5.4, 0, 0.75).obj('crate', 27.4, 7.4, 0, 0.9, 0);

    // Kitchen and larder.
    b.obj('stove', 20.2, 8.65).obj('cauldron', 21.4, 8.7).obj('kitchen-counter', 21.9, 11).obj('kitchen-counter', 23.1, 8.65).obj('stool', 20.4, 13.3, 0, 0.8).obj('barrel', 24.4, 13.4, 0, 0.9, 0)
      .obj('larder-shelf', 26.5, 8.55).obj('keg-rack', 27.4, 10.6, 90).obj('crate', 27.4, 13.3, 0, 0.9, 1).obj('barrel', 26.4, 13.4, 0, 0.9, 1);

    // The forge in the yard, under the open sky.
    b.obj('forge', 26.4, 15.3).obj('anvil', 26.2, 17.4).obj('weapon-rack', 23.9, 14.8).obj('workbench', 23.4, 18.6).obj('barrel', 24.8, 16.2, 0, 0.9, 0)
      .obj('crate', 27.4, 19.3, 12, 1, 0).obj('well', 9.5, 17.6).obj('bench', 11.6, 16, 0);

    return b
      .scatter([['tree', true], ['bush', false]], (x, y) => (x < 7.5 && y > 16.5) || (x > 1 && x < 5 && y > 15.5), { preset: 'forest' })
      .scatter([['bush', true]], (x, y) => (y < 1.3 && x > 1) || (x < 1.2 && y < 14) || (x > 28.8 && y < 14), { density: 0.6, sizeMin: 0.6, sizeMax: 0.9 })
      .light(14.5, 4, 5).light(11.6, 9, 4, '#ffb070').light(14.5, 10, 5).light(7.5, 4.4, 4, '#ffb070').light(6.3, 11.4, 4)
      .light(21.5, 4.6, 4).light(21, 9.6, 4, '#ffb070').light(26, 5.4, 3).light(26.4, 15.6, 5, '#ff9a50')
      .doc;
  },
};
