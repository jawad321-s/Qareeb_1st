// Layout of the complete ERD drawn by erd_svg.cjs: where each box goes, which
// side of each box a relationship leaves from / arrives at (t, b, l, r), and
// the groups drawn behind the boxes. Pixels from the top-left corner.
//
// Plan: users in the middle; the user's own records, support and verification
// across the top; artisans and the service catalogue on the left; requests
// below users with everything about a job in a row underneath; subscriptions
// and settings on the right. The lines from users to the job records run down
// one channel on the right and under the row, so they cross nothing.

module.exports = {
  title: 'مخطط الكيانات والعلاقات (ERD) لقاعدة بيانات تطبيق قريب',
  minW: { users: 300, requests: 300 },
  step: 22,
  layout(sz) {
    const W = (n) => sz(n)[0], H = (n) => sz(n)[1];
    const pos = {};
    // A row of boxes from x, with the gap before each one.
    const row = (y, x, items) => {
      for (const [n, gap] of items) { x += gap; pos[n] = [x, y]; x += W(n); }
      return x;
    };
    const TOP = 130, UX = 1060, UY = 540, RY = 1000, ROW_Y = 1560;
    // Top row. broadcasts sits right above its line on users (5th of 8).
    row(TOP, 90, [['publicProfiles', 24], ['notifications', 36], ['fcmTokens', 36]]);
    const bx = Math.round(UX + (300 * 5) / 9 - W('broadcasts') / 2);
    pos.adminLog = [bx - 36 - W('adminLog'), TOP];
    const g2 = row(TOP, bx, [['broadcasts', 0], ['suggestions', 36], ['supportThreads', 36], ['supportMessages', 140]]);
    const right = row(TOP, g2 + 24 + 50, [['verificationRequests', 24], ['verificationFiles', 140]]);
    // Middle: users; artisans and the catalogue on the left, centred in a column.
    pos.users = [UX, UY];
    const colX = 690; // centre of the left column
    const userL = UY + 32 + 277 * 0.75; // where users' line to artisanProfiles leaves
    pos.artisanProfiles = [colX - W('artisanProfiles') / 2, Math.round(userL - 32 - (H('artisanProfiles') - 32) / 2)];
    pos.categories = [colX - W('categories') / 2, 1010];
    pos.services = [colX - W('services') / 2, 1250];
    // Where their lines meet requests: level with them, so the lines are straight.
    const atReq = (n) => (pos[n][1] + 32 + (H(n) - 32) / 2 - (RY + 32)) / (H('requests') - 32);
    // Requests, and its records in a row centred under it.
    pos.requests = [UX, RY];
    const rowItems = ['reviews', 'offers', 'chatKey', 'messages', 'complaints', 'hiddenChats'];
    const rowW = rowItems.reduce((s, n) => s + W(n), 0) + 48 * (rowItems.length - 1);
    const rowEnd = row(ROW_Y, UX + 150 - rowW / 2 - 48, rowItems.map((n) => [n, 48]));
    // Lines from users to the request's records: right-hand channel, then
    // the "bus" under the row (outermost first).
    const lowest = Math.max(...rowItems.map((n) => ROW_Y + H(n)));
    const CH_X = rowEnd + 24 + 96, STEP = 16, BUS_Y = lowest + 40 + 5 * STEP;
    const bus = (i) => ({ from: 'r', to: 'b', fromAt: (i + 2) / 8, labelSeg: 0,
      via: [[CH_X - i * STEP, '='], [CH_X - i * STEP, BUS_Y - i * STEP], ['~', BUS_Y - i * STEP]] });
    // Subscriptions and settings: a column right of the channel.
    const sx = CH_X + 70 + 120; // column centre
    let y = 620;
    for (const n of ['subscriptions', 'customPlans', 'settings_plans', 'settings_platform']) {
      pos[n] = [Math.round(sx - W(n) / 2), y];
      y += H(n) + 104;
    }
    return {
      size: [Math.max(right + 24 + 70, sx + 160), BUS_Y + 70],
      legend: [90, ROW_Y],
      pos,
      routes: {
        'users>publicProfiles>public view': { from: 't', to: 'b' },
        'users>notifications>receives': { from: 't', to: 'b' },
        'users>fcmTokens>push devices': { from: 't', to: 'b' },
        'users>adminLog>admin action on': { from: 't', to: 'b' },
        'broadcasts>users>delivered to': { from: 'b', to: 't', labelSide: 'r' },
        'users>suggestions>proposes': { from: 't', to: 'b' },
        'users>supportThreads>support chat': { from: 't', to: 'b' },
        'users>verificationRequests>submits (artisan)': { from: 't', to: 'b' },
        // Same height at both ends: a straight line.
        'supportThreads>supportMessages>contains': { from: 'r', to: 'l', fromAt: 0.5, toAt: (65 - 18) / (H('supportMessages') - 50) },
        'verificationRequests>verificationFiles>documents': { from: 'r', to: 'l', fromAt: (50 + (H('verificationFiles') - 50) / 2 - 32) / (H('verificationRequests') - 32), toAt: 0.5 },
        'users>artisanProfiles>artisan details': { from: 'l', to: 'r', fromAt: 0.75 },
        'artisanProfiles>categories>offers': { from: 'b', to: 't' },
        'categories>services>contains': { from: 'b', to: 't' },
        'categories>requests>classifies': { from: 'r', to: 'l', toAt: atReq('categories') },
        'services>requests>service asked': { from: 'r', to: 'l', toAt: atReq('services') },
        'users>requests>posts (customer)': { from: 'b', to: 't', labelSide: 'l' },
        'users>requests>assigned (artisan)': { from: 'b', to: 't' },
        'requests>reviews>rated (0..2)': { from: 'b', to: 't', labelSeg: 'last' },
        'requests>offers>receives': { from: 'b', to: 't', labelSeg: 'last' },
        'requests>chatKey>encrypts chat': { from: 'b', to: 't', labelSeg: 'last' },
        'requests>messages>chat': { from: 'b', to: 't', labelSeg: 'last' },
        'requests>complaints>about': { from: 'b', to: 't', labelSeg: 'last' },
        'requests>hiddenChats>hidden as': { from: 'b', to: 't', labelSeg: 'last' },
        'users>reviews>writes / receives': bus(0),
        'users>offers>sends (artisan)': bus(1),
        'users>messages>writes': bus(2),
        'users>complaints>reports': { ...bus(3), toAt: 1 / 3 },
        'users>complaints>is reported': { ...bus(4), toAt: 2 / 3 },
        'users>hiddenChats>hides': bus(5),
        'users>subscriptions>buys (artisan)': { from: 'r', to: 'l', fromAt: 1 / 8, mid: CH_X + 40, labelSeg: 0 },
        'customPlans>subscriptions>bought as': { from: 't', to: 'b' },
        'settings_plans>customPlans>contains': { from: 't', to: 'b' },
      },
    };
  },
  groups: [
    { title: 'بيانات المستخدم', members: ['publicProfiles', 'notifications', 'fcmTokens'], fill: '#F0F7FF', stroke: '#2563EB' },
    { title: 'الدعم والإدارة', members: ['adminLog', 'broadcasts', 'suggestions', 'supportThreads', 'supportMessages'], fill: '#FFF7ED', stroke: '#C2410C' },
    { title: 'توثيق الحرفيين', members: ['verificationRequests', 'verificationFiles'], fill: '#F0FDF4', stroke: '#15803D' },
    { title: 'الحرفيون والخدمات', members: ['artisanProfiles', 'categories', 'services'], fill: '#F5F3FF', stroke: '#6D28D9' },
    { title: 'الطلبات والعروض والمحادثة والتقييم', parts: [['requests'], ['reviews', 'offers', 'chatKey', 'messages', 'complaints', 'hiddenChats']], extendRight: 230, fill: '#F8FAFC', stroke: '#334155' },
    { title: 'الاشتراكات والإعدادات', members: ['subscriptions', 'customPlans', 'settings_plans', 'settings_platform'], fill: '#FDF2F8', stroke: '#BE185D' },
  ],
};
