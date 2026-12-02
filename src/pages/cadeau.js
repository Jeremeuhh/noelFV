import { boot, render } from '../lib/layout.js';
import { h } from '../lib/dom.js';

const ctx = await boot({ auth: true });
if (ctx) render('Bientôt', h('p', { class: 'lead' }, 'Cette page arrive dans la prochaine étape.'));
