import { localDate } from './domain';
import { agendaBody, localZone, momBody } from './meetings';
import { pageSummary } from './pages';
import { bullets, checklist, heading, newBody, para, paragraphs, table, text, type DocComment, type PageBody, type RichNode } from './richtext';
import { mockRecording, mockScreenshot } from './sampleAssets';
import { uuid, type CohivraStore, type Draft } from './store';
import type { Meeting, PageKind, Priority, TableName, TaskStatus, TaskType } from './types';

/** What the sample data added, kept so it can be taken out again. */
export type SampleManifest = Partial<Record<TableName, string[]>>;

export const SAMPLE_KEY = 'cohivra.sample.v1';
const PEOPLE = ['Maria Santos', 'John Reyes', 'Alex Rivera', 'Priya Nair'];
const PROJECTS = ['Harbor Mobile App', 'Campus Wellness Study'];

/**
 * Fills the personal workspace with made-up work: two projects, people, sprints, tasks and tickets, meetings with agendas,
 * notes and minutes, every kind of document, files, a recording and references. Nothing here is real.
 */
export async function addSampleData(store: CohivraStore, now = new Date()): Promise<SampleManifest> {
  if (store.mode !== 'local') throw new Error('Sample data can only be added to the personal workspace.');
  const start = await store.load();
  if (start.projects.some((p) => PROJECTS.includes(p.name))) throw new Error('The sample projects are already here. Remove them first to add them again.');

  const made: SampleManifest = {};
  const add = async <K extends TableName>(table: K, row: Draft<K>) => {
    const saved = await store.insert(table, { id: uuid(), ...row } as Draft<K>);
    ((made[table] ??= []) as string[]).push((saved as { id: string }).id);
    return saved;
  };

  for (const name of PEOPLE) {
    if (!start.members.some((m) => m.full_name.toLowerCase() === name.toLowerCase())) await store.addMember('', 'member', name);
  }
  const people = (await store.load()).members;
  const who = (name: string) => people.find((m) => m.full_name.toLowerCase() === name.toLowerCase())!.user_id;
  const me = start.userId;
  const [maria, john, alex, priya] = PEOPLE.map(who);
  const everyone = [me, maria, john, alex, priya];

  const day = (offset: number) => localDate(new Date(now.getTime() + offset * 86400000));
  const at = (offset: number, hour: number, minute = 0) => { const d = new Date(now.getTime() + offset * 86400000); d.setHours(hour, minute, 0, 0); return d.toISOString(); };

  // Projects and sprints
  const harbor = await add('projects', { name: PROJECTS[0], key: 'HARB', description: 'A mobile app for booking boat berths. New sign-up, payments and a faster home screen.' });
  const study = await add('projects', { name: PROJECTS[1], key: 'CAMP', description: 'A small research study on student sleep and stress, with interviews and a survey.' });
  const sprint3 = await add('sprints', { project_id: harbor.id, name: 'Sprint 3 · Login', goal: 'Let people sign in and stay signed in', starts_on: day(-27), ends_on: day(-14), state: 'completed' });
  const sprint4 = await add('sprints', { project_id: harbor.id, name: 'Sprint 4 · Onboarding', goal: 'A new person can join and book in five minutes', starts_on: day(-13), ends_on: day(1), state: 'active' });
  const sprint5 = await add('sprints', { project_id: harbor.id, name: 'Sprint 5 · Payments', goal: 'Pay with a saved card', starts_on: day(2), ends_on: day(15), state: 'planned' });

  // Tasks
  const task = (project: string, sprint: string | null, title: string, status: TaskStatus, who: string | null, extra: { type?: TaskType; priority?: Priority; due?: number | null; points?: number; description?: string; meeting?: string } = {}) =>
    add('tasks', {
      project_id: project, sprint_id: sprint, title, status, assignee_id: who, type: extra.type ?? 'task', priority: extra.priority ?? 'medium',
      due_date: extra.due == null ? null : day(extra.due), points: extra.points ?? null, description: extra.description ?? '', meeting_id: extra.meeting ?? null,
    });
  await task(harbor.id, sprint4.id, 'Onboarding revamp', 'in_progress', me, { type: 'epic', priority: 'high', due: 1, points: 21, description: 'Everything a new boat owner sees from the first launch to the first booking.' });
  const welcome = await task(harbor.id, sprint4.id, 'Design the welcome screens', 'done', maria, { type: 'story', due: -3, points: 5 });
  const signup = await task(harbor.id, sprint4.id, 'Build sign-up with email and Google', 'in_progress', john, { type: 'story', priority: 'high', due: 3, points: 8 });
  const privacy = await task(harbor.id, sprint4.id, 'Write the privacy notice', 'in_review', me, { due: 1, points: 3 });
  const helpArticle = await task(harbor.id, sprint4.id, 'Update the onboarding help article', 'todo', me, { due: -2, points: 2 });
  await task(harbor.id, sprint4.id, 'Set up crash reporting', 'todo', priya, { due: 9, points: 3 });
  await task(harbor.id, null, 'Prepare store listing screenshots', 'backlog', null, { priority: 'low' });
  await task(harbor.id, sprint5.id, 'Payment with saved cards', 'backlog', null, { type: 'story', priority: 'high', points: 13 });
  const bugLogin = await task(harbor.id, sprint4.id, 'Login button does nothing on small phones', 'todo', john, { type: 'bug', priority: 'urgent', due: 0, points: 2 });
  const bugCart = await task(harbor.id, sprint4.id, 'Wrong total shown in the cart', 'in_progress', alex, { type: 'bug', priority: 'high', due: 2, points: 3 });
  const bugTypo = await task(harbor.id, sprint3.id, 'Typo on the welcome screen', 'done', maria, { type: 'bug', priority: 'low', points: 1 });
  const bugProfile = await task(harbor.id, sprint4.id, 'Profile photo is cut off on tablets', 'in_review', priya, { type: 'bug', priority: 'medium', due: 4, points: 2 });

  const recruit = await task(study.id, null, 'Recruit 30 participants', 'in_progress', me, { priority: 'high', due: 6 });
  await task(study.id, null, 'Translate the survey', 'todo', priya, { due: 8 });
  const consent = await task(study.id, null, 'Draft the consent form', 'done', alex, { due: -9 });
  const analyse = await task(study.id, null, 'Analyse the pilot answers', 'in_review', john, { priority: 'high', due: 2 });
  await task(study.id, null, 'Write the ethics application', 'todo', me, { type: 'story', due: 5, points: 5 });
  await task(study.id, null, 'Book the interview room', 'done', alex, { priority: 'low', due: -4 });

  // Comments on tasks
  const talk = (task_id: string, author_id: string, body: string, ago: number) => add('comments', { task_id, author_id, body, created_at: at(-ago, 11) });
  await talk(signup.id, me, 'Please keep the Google button below the email form.', 3);
  await talk(signup.id, john, 'Will do. I will also add a "show password" eye.', 2);
  await talk(bugLogin.id, priya, 'I can repeat this on a small Android phone. The keyboard covers the button.', 1);
  await talk(welcome.id, me, 'Looks great. Approved.', 4);
  await talk(analyse.id, me, 'Can you add a short table of the five main themes?', 1);
  await talk(privacy.id, maria, 'Legal asked for a line about how long we keep data.', 2);

  // Pages
  const when = (ago: number) => at(-ago, 15, 30);
  const page = async (kind: PageKind, title: string, body: PageBody, extra: { project?: string | null; task?: string; meeting?: string; by?: string; ago?: number; older?: PageBody[] } = {}) => {
    const id = uuid();
    const versions = [];
    for (const [i, earlier] of (extra.older ?? []).entries()) {
      const vid = uuid();
      await store.writeBody(vid, JSON.stringify(earlier));
      versions.push({ id: vid, saved_at: at(-((extra.ago ?? 1) + i + 1), 16), words: pageSummary(earlier).words });
    }
    const saved = await store.insert('pages', {
      id, kind, title, project_id: extra.project ?? null, task_id: extra.task ?? null, meeting_id: extra.meeting ?? null,
      ...pageSummary(body), versions, updated_at: when(extra.ago ?? 1), created_by: extra.by ?? me,
    });
    (made.pages ??= []).push(saved.id);
    await store.writeBody(id, JSON.stringify(body));
    return saved;
  };
  const body = (...content: RichNode[]) => newBody(content);
  const mark = (id: string): { type: string; attrs: { id: string } }[] => [{ type: 'comment', attrs: { id } }];
  const line = (...parts: [string, string?][]): RichNode => ({ type: 'paragraph', content: parts.map(([value, comment]) => text(value, comment ? mark(comment) : undefined)) });
  const picture = (kind: 'login' | 'cart' | 'profile', alt: string, notes: string[]): RichNode =>
    ({ type: 'image', attrs: { src: mockScreenshot(kind), alt, width: 60, align: 'center', notes, original: null } });

  // Tickets, each with its own report and a made-up screenshot
  await page('ticket', bugLogin.title, body(
    heading(2, 'What happens'),
    para('On a phone with a small screen, tapping "Log in" does nothing. There is no error and the screen does not change.'),
    picture('login', 'Login screen with the keyboard open', ['The Log in button is hidden behind the keyboard.']),
    heading(2, 'How to repeat it'),
    bullets(['Open the app on a phone with a screen smaller than 5.5 inches.', 'Tap the password box so the keyboard opens.', 'Try to tap "Log in".'], 'orderedList'),
    heading(2, 'What should happen'),
    para('The screen should scroll so the button stays visible above the keyboard.'),
  ), { task: bugLogin.id, by: priya, ago: 1 });
  await page('ticket', bugCart.title, body(
    heading(2, 'What happens'),
    para('The cart total ignores the discount code, so people see a higher price than they pay.'),
    picture('cart', 'Cart with the wrong total', ['The total should be 36.00 after the code SAIL10.']),
    heading(2, 'Notes'),
    para('Only happens when two items are in the cart. A single item is correct.'),
  ), { task: bugCart.id, by: me, ago: 2 });
  await page('ticket', bugTypo.title, body(para('The welcome title says "Wellcome". It should say "Welcome".')), { task: bugTypo.id, by: maria, ago: 12 });
  await page('ticket', bugProfile.title, body(
    heading(2, 'What happens'), para('On a tablet the top of the profile photo is hidden under the header.'),
    picture('profile', 'Profile page on a tablet', ['The photo starts under the blue header.']),
  ), { task: bugProfile.id, by: me, ago: 3 });

  // Task documents. Some belong to other people, so they show as comment-only.
  const nameOf = (id: string) => people.find((m) => m.user_id === id)?.full_name ?? 'Someone';
  const thread = (id: string, quote: string, body_: string, replies: DocComment['replies'], author: string, ago: number, resolved = false): DocComment =>
    ({ id, author_id: author, author: nameOf(author), body: body_, at: at(-ago, 10), quote, replies, ...(resolved ? { resolved: true } : {}) });
  const welcomeNote = body(
    heading(1, 'Welcome screens'),
    para('Three screens introduce the app. Each one has a single idea and one button.'),
    table(['Screen', 'Idea', 'Button'], [['1', 'Find a berth near you', 'Next'], ['2', 'Book in two taps', 'Next'], ['3', 'Pay safely', 'Get started']]),
    heading(2, 'Decisions'),
    bullets(['Use photographs of real harbours.', 'Keep the text under 12 words per screen.']),
  );
  await page('task', welcome.title, welcomeNote, { project: harbor.id, task: welcome.id, by: maria, ago: 4 });

  const signupId = uuid();
  const signupDoc = body(
    heading(1, 'Sign-up flow'),
    line(['People can create an account with an email address or with a Google account. '], ['A confirmation email is sent, and the account works at once', signupId], ['.']),
    heading(2, 'Steps'),
    bullets(['Choose email or Google.', 'Enter a name and a password of at least 8 characters.', 'Confirm the email.', 'Land on the home screen.'], 'orderedList'),
    heading(2, 'Still to do'),
    checklist([{ text: 'Error messages for a used email', done: true }, { text: 'Show password button', done: true }, { text: 'Apple sign-in' }, { text: 'Tests for the confirmation link' }]),
  );
  signupDoc.comments = [thread(signupId, 'A confirmation email is sent, and the account works at once', 'Should the account work before the email is confirmed? Legal prefers not.', [{ author: nameOf(john), body: 'Good point. I will block bookings until it is confirmed.', at: at(-1, 14) }], me, 2)];
  await page('task', signup.title, signupDoc, { project: harbor.id, task: signup.id, by: john, ago: 1 });

  const privacyId = uuid();
  const privacyDoc = body(
    heading(1, 'Privacy notice'),
    para('This notice explains what Harbor collects, why, and for how long.'),
    heading(2, 'What we collect'),
    bullets(['Your name and email address', 'Your bookings and payment status', 'The phone model, to fix crashes']),
    heading(2, 'How long we keep it'),
    line(['We keep account data while the account is open and for '], ['12 months', privacyId], [' after it is closed.']),
  );
  privacyDoc.comments = [thread(privacyId, '12 months', 'Please check this against the legal policy.', [], maria, 2, true)];
  await page('task', privacy.title, privacyDoc, { project: harbor.id, task: privacy.id, ago: 2, older: [body(heading(1, 'Privacy notice'), para('Draft. To be written.'))] });

  await page('task', helpArticle.title, body(heading(1, 'Help article: getting started'), para('Outline of the article:'), checklist([{ text: 'Create an account' }, { text: 'Add your boat' }, { text: 'Book your first berth' }])), { project: harbor.id, task: helpArticle.id, ago: 5 });
  await page('task', recruit.title, body(
    heading(1, 'Recruitment plan'),
    para('Goal: 30 students from three faculties, aged 18 to 25.'),
    table(['Channel', 'Target', 'Status'], [['Class announcements', '12', 'Done'], ['Student union newsletter', '10', 'Sent'], ['Posters in the library', '8', 'Planned']]),
  ), { project: study.id, task: recruit.id, ago: 2 });
  await page('task', analyse.title, body(
    heading(1, 'Pilot analysis'),
    para('Nine pilot participants answered the sleep and stress survey.'),
    table(['Theme', 'Mentions'], [['Late-night screen time', '7'], ['Exam pressure', '6'], ['Noisy housing', '3'], ['Caffeine', '3'], ['Part-time work', '2']]),
    heading(2, 'Next'), para('Compare the themes with the interview notes once the first interviews are done.'),
  ), { project: study.id, task: analyse.id, by: john, ago: 1 });

  // Documents of every other kind
  const proposalOld = body(heading(1, 'Harbor 2.0 proposal'), para('First draft. Summary and goals only.'));
  await page('proposal', 'Harbor 2.0 proposal', body(
    heading(1, 'Harbor 2.0 proposal'),
    heading(2, 'Summary'), para('Harbor 2.0 makes it simple to join, book and pay. We aim for 5,000 monthly users by the end of next year.'),
    heading(2, 'Problem'), para('New users leave during sign-up, and most cannot find a free berth quickly.'),
    heading(2, 'Goals'), bullets(['Cut sign-up time to under two minutes.', 'Show free berths on a map.', 'Pay with a saved card.']),
    heading(2, 'Timeline'), table(['Step', 'Start', 'End'], [['Onboarding', day(-13), day(1)], ['Payments', day(2), day(15)], ['Map search', day(16), day(40)]]),
    heading(2, 'Budget'), table(['Item', 'Cost'], [['Design', '4,000'], ['Development', '18,000'], ['Testing devices', '1,200']]),
    heading(2, 'Risks'), bullets(['Payment provider approval may take two weeks.', 'Map data licence is not signed.']),
  ), { project: harbor.id, ago: 6, older: [proposalOld] });
  await page('report', 'Harbor progress report: Sprint 3', body(
    heading(1, 'Progress report'),
    heading(2, 'Summary'), para('Sprint 3 finished on time. Sign-in works on both phones and stays signed in for 30 days.'),
    heading(2, 'Findings'), table(['Measure', 'Before', 'After'], [['Sign-in success', '82%', '97%'], ['Time to sign in', '48 s', '19 s']]),
    heading(2, 'Recommendations'), bullets(['Add Google sign-in next.', 'Keep a short tutorial for first-time users.']),
    heading(2, 'Next steps'), checklist([{ text: 'Plan Sprint 4', done: true }, { text: 'Start the onboarding designs', done: true }, { text: 'Ask support for the top five complaints' }]),
  ), { project: harbor.id, ago: 14 });
  await page('project', 'Harbor: how the app works', body(
    heading(1, 'Project documentation'),
    heading(2, 'Overview'), para('Harbor has a phone app and a small server. The app talks to the server over the internet.'),
    heading(2, 'Requirements'), bullets(['Works on phones from the last four years', 'Works offline for viewing bookings', 'Pay by card']),
    heading(2, 'Decisions'), table(['Decision', 'Why'], [['One codebase for both phones', 'Small team'], ['Hosted database', 'No servers to run']]),
    heading(2, 'Open items'), checklist([{ text: 'Choose a payment provider' }, { text: 'Write the data-retention policy', done: true }]),
  ), { project: harbor.id, ago: 9 });
  await page('doc', 'Interview script', body(
    heading(1, 'Interview script'),
    para('Read the introduction, then ask the questions in order. Thank the participant at the end.'),
    heading(2, 'Questions'),
    bullets(['How many hours do you sleep on a school night?', 'What keeps you awake?', 'When did you last feel very stressed, and what helped?', 'What would make your week easier?'], 'orderedList'),
  ), { project: study.id, ago: 3 });
  await page('doc', 'Study protocol', body(
    heading(1, 'Study protocol'),
    para('This study asks students about sleep and stress during the semester.'),
    heading(2, 'Method'), para('A survey for everyone, then short interviews with ten volunteers.'),
    heading(2, 'Schedule'), table(['Week', 'Work'], [['1–2', 'Recruit'], ['3–4', 'Survey'], ['5–7', 'Interviews'], ['8', 'Report']]),
  ), { project: study.id, ago: 8 });
  await page('note', 'Ideas for the next release', body(heading(1, 'Ideas'), bullets(['Weather warning on the booking screen', 'Share a berth with a friend', 'Dark mode for night sailing', 'Offline harbour maps'])), { ago: 2 });
  await page('note', 'My week', body(heading(1, 'This week'), checklist([{ text: 'Finish the privacy notice' }, { text: 'Call the printer about the posters', done: true }, { text: 'Read two papers on student sleep' }])), { ago: 0 });
  await page('doc', 'Team handbook', body(
    heading(1, 'Team handbook'),
    heading(2, 'How we work'), ...paragraphs('We meet every Tuesday.\nWe write decisions down.\nWe ask for help early.'),
    heading(2, 'Who to ask'), table(['Topic', 'Person'], [['Design', 'Maria'], ['Sign-in and payments', 'John'], ['Testing', 'Priya'], ['Research', 'Alex']]),
  ), { ago: 20 });

  // Meetings. A held meeting gets an agenda, notes and minutes; a coming one gets an agenda.
  const meeting = (row: Partial<Meeting> & { title: string; starts_at: string }) =>
    add('meetings', {
      project_id: harbor.id, duration_minutes: 45, status: 'scheduled', attendee_ids: everyone, organizer_id: me, mode: 'online', video_link: '', location: '',
      reminder_minutes: 10, absent_ids: [], topics: [], transcript: '', description: '', agenda: '', minutes: '', decisions: '', has_mom: false, time_zone: localZone(), ...row,
    });
  const topic = (title: string, leader: string | null, minutes: number) => ({ id: uuid(), title, leader_id: leader, minutes });
  const actionTask = (project: string, meetingId: string, title: string, status: TaskStatus, who: string, due: number) => task(project, null, title, status, who, { due, meeting: meetingId });

  const planning = await meeting({
    title: 'Sprint 4 planning', starts_at: at(-13, 10), duration_minutes: 60, status: 'held', mode: 'online', video_link: 'https://meet.example.com/harbor-planning',
    absent_ids: [priya], attendee_ids: [me, maria, john, alex],
    description: 'Choose the work for the next two weeks.', agenda: 'Review the last sprint\nChoose the stories\nAgree who does what',
    topics: [topic('Review of Sprint 3', me, 10), topic('Onboarding stories', maria, 25), topic('Capacity and holidays', john, 10)],
    minutes: 'The team reviewed Sprint 3 and agreed on the onboarding stories for Sprint 4.', decisions: 'Google sign-in goes into this sprint.\nPayments move to Sprint 5.',
    has_mom: true, approved_at: at(-12, 9), approved_by: me,
  });
  await actionTask(harbor.id, planning.id, 'Share the welcome screen designs', 'done', maria, -9);
  await actionTask(harbor.id, planning.id, 'Ask the payment provider about approval time', 'in_progress', john, 2);
  await actionTask(harbor.id, planning.id, 'Book test phones for the team', 'done', alex, -8);

  const weekly = await meeting({
    title: 'Weekly sync', starts_at: at(-6, 14), duration_minutes: 30, status: 'held', mode: 'in_person', location: 'Room 2', attendee_ids: [me, maria, john, priya], absent_ids: [alex],
    agenda: 'Blockers\nBug review', topics: [topic('Blockers', me, 10), topic('Open bugs', priya, 20)],
    minutes: 'Two bugs were found on small phones. The sign-up work is on track.', decisions: 'The login bug is urgent and goes first.',
    has_mom: true,
    transcript: 'Me: Let us start with blockers.\nJohn: The sign-up screens are almost ready. I need the Google keys.\nPriya: The login button is hidden by the keyboard on small phones.\nMe: That one is urgent. John, can you fix it first?\nJohn: Yes, today.',
  });
  await actionTask(harbor.id, weekly.id, 'Fix the login button on small phones', 'todo', john, 0);
  await actionTask(harbor.id, weekly.id, 'Send the Google sign-in keys to John', 'done', me, -5);

  const review = await meeting({
    title: 'Sprint review', starts_at: at(-1, 15), mode: 'hybrid', location: 'Room 1', video_link: 'https://meet.example.com/harbor-review',
    status: 'held', duration_minutes: 50, attendee_ids: everyone, topics: [topic('Demo of the welcome screens', maria, 15), topic('Beta feedback', alex, 20)],
    minutes: 'Maria showed the welcome screens. The beta testers liked the photographs but found the cart confusing.', decisions: 'Fix the cart total before the next beta.',
  });
  await actionTask(harbor.id, review.id, 'Review the beta feedback', 'todo', me, 3);
  await actionTask(harbor.id, review.id, 'Fix the cart total', 'in_progress', alex, 2);

  const critique = await meeting({ title: 'Design critique', starts_at: at(1, 10), duration_minutes: 45, topics: [topic('Welcome screens', maria, 20), topic('Sign-up form', john, 20)], description: 'Show the new designs and collect feedback.', agenda: 'Bring one screen you want help with.' });
  const demo = await meeting({ title: 'Stakeholder demo', starts_at: at(8, 13), duration_minutes: 60, mode: 'hybrid', location: 'Main hall', video_link: 'https://meet.example.com/harbor-demo', reminder_minutes: 1440, topics: [topic('What is new', me, 15), topic('Live demo', john, 30), topic('Questions', null, 15)] });
  await meeting({ title: 'Vendor call', starts_at: at(3, 16), duration_minutes: 30, status: 'cancelled', attendee_ids: [me, john], description: 'Cancelled: the provider sent the answers by email.' });
  const kickoff = await meeting({
    project_id: study.id, title: 'Study kickoff', starts_at: at(-10, 11), duration_minutes: 60, status: 'held', mode: 'in_person', location: 'Library meeting room', attendee_ids: [me, alex, priya, john],
    topics: [topic('Aims of the study', me, 15), topic('Roles', alex, 15), topic('Ethics and consent', priya, 20)], agenda: 'Aims\nRoles\nEthics',
    minutes: 'Agreed on the aims and who does what. The ethics application is the first big step.', decisions: 'Run a pilot with nine students before the main survey.',
    has_mom: true, approved_at: at(-9, 10), approved_by: me,
  });
  await actionTask(study.id, kickoff.id, 'Book the interview room', 'done', alex, -4);
  await actionTask(study.id, kickoff.id, 'Send the ethics checklist to the team', 'done', priya, -7);
  const training = await meeting({ project_id: study.id, title: 'Interview training', starts_at: at(4, 9), duration_minutes: 90, mode: 'in_person', location: 'Library meeting room', attendee_ids: [me, alex, priya], topics: [topic('How to start an interview', alex, 30), topic('Practice in pairs', null, 45)] });

  // Agendas, notes and minutes
  const held = async (m: { id: string }, minutesToo: boolean, noteLines: RichNode[], by: string) => {
    const s = await store.load();
    const row = s.meetings.find((x) => x.id === m.id)!;
    const agenda = agendaBody(s, row);
    await page('agenda', `Agenda: ${row.title}`, agenda, { project: row.project_id, meeting: row.id, by: me, ago: 14 });
    const notes = body(heading(1, `Meeting notes: ${row.title}`), ...noteLines);
    await page('meeting_notes', `Meeting notes: ${row.title}`, notes, { project: row.project_id, meeting: row.id, by, ago: 5 });
    if (minutesToo) await page('mom', `Minutes: ${row.title}`, momBody(s, row, { agenda: agenda.doc, notes: notes.doc }), { project: row.project_id, meeting: row.id, by: me, ago: 5 });
  };
  await held(planning, true, [heading(2, 'Discussion'), bullets(['Sprint 3 delivered 34 of 36 points.', 'Onboarding needs three new screens and a sign-up flow.', 'John is away for two days in week two.']), heading(2, 'Decisions'), bullets(['Google sign-in goes into Sprint 4.', 'Payments move to Sprint 5.'])], me);
  await held(weekly, true, [heading(2, 'Discussion'), bullets(['The login button is hidden by the keyboard on small phones.', 'The cart total ignores discount codes.']), heading(2, 'Decisions'), bullets(['The login bug goes first.'])], priya);
  await held(review, false, [heading(2, 'Demo'), para('Maria showed the three welcome screens on a real phone.'), heading(2, 'Feedback'), bullets(['Photographs were liked.', 'The cart total confused two testers.']), heading(2, 'Decisions'), bullets(['Fix the cart before the next beta.'])], me);
  await held(kickoff, true, [heading(2, 'Discussion'), bullets(['Aim: understand sleep and stress in the semester.', 'Alex leads recruitment, Priya leads ethics.']), heading(2, 'Decisions'), bullets(['A pilot of nine students comes first.'])], alex);
  for (const m of [critique, demo, training]) {
    const s = await store.load();
    const row = s.meetings.find((x) => x.id === m.id)!;
    await page('agenda', `Agenda: ${row.title}`, agendaBody(s, row), { project: row.project_id, meeting: row.id, by: me, ago: 1 });
  }

  // A recording on the weekly sync
  const path = await store.upload('recordings', 'weekly-sync.wav', new Blob([mockRecording(3) as BlobPart], { type: 'audio/wav' }), 'audio/wav');
  await add('recordings', { meeting_id: weekly.id, path, mime: 'audio/wav', duration_seconds: 3, size_bytes: 44 + 24000, created_by: me });

  // Files
  const file = async (name: string, content: string, mime: string, extra: { project: string; task?: string; meeting?: string }) => {
    const blob = new Blob([content], { type: mime });
    const stored = await store.upload('documents', name, blob, mime);
    await add('documents', { name, path: stored, mime, size_bytes: blob.size, project_id: extra.project, task_id: extra.task ?? null, meeting_id: extra.meeting ?? null, uploaded_by: me });
  };
  await file('release-checklist.txt', 'Release checklist\n\n[x] Update the version number\n[x] Run all tests\n[ ] Check the privacy notice\n[ ] Write the release notes\n', 'text/plain', { project: harbor.id, task: privacy.id });
  await file('beta-feedback.csv', 'Tester,Rating,Comment\nAna,5,Loved the photographs\nBen,3,Cart total was confusing\nChloe,4,Sign-up was quick\nDev,2,Login button hidden on my phone\n', 'text/csv', { project: harbor.id, meeting: review.id });
  await file('interview-questions.txt', 'Interview questions\n\n1. How many hours do you sleep on a school night?\n2. What keeps you awake?\n3. What would make your week easier?\n', 'text/plain', { project: study.id });
  await file('consent-form-draft.txt', 'Consent form (draft)\n\nI understand that taking part is voluntary and that I can stop at any time.\nMy answers will be kept private and shown only as groups.\n', 'text/plain', { project: study.id, task: consent.id });

  // References
  const reference = (project: string, title: string, authors: string[], year: number, venue: string, tags: string[], read: boolean, extra: Partial<Draft<'library_references'>> = {}) =>
    add('library_references', { project_id: project, type: 'article', title, authors, year, venue, tags, is_read: read, abstract: '', notes: '', added_by: me, ...extra });
  await reference(study.id, 'Sleep and stress in university students', ['Lee, Hana', 'Okafor, Sam'], 2021, 'Journal of Student Health', ['sleep', 'stress'], true, { volume: '12', issue: '2', pages: '101-118', abstract: 'A survey of 800 students shows that short sleep predicts higher stress in exam weeks.', notes: 'Good model for our survey questions.' });
  await reference(study.id, 'Screen time before bed and sleep quality', ['Rivera, Alex'], 2019, 'Sleep Research Letters', ['sleep', 'screens'], true, { volume: '5', pages: '33-41' });
  await reference(study.id, 'A guide to thematic analysis', ['Braun, Virginia', 'Clarke, Victoria'], 2006, 'Qualitative Research in Psychology', ['method'], false, { volume: '3', issue: '2', pages: '77-101', doi: '10.1191/1478088706qp063oa' });
  await reference(harbor.id, 'Designing mobile onboarding', ['Nair, Priya'], 2022, 'Mobile Design Conference', ['onboarding', 'design'], false, { type: 'conference', notes: 'Short flows beat long tutorials.' });
  await reference(harbor.id, 'Accessible mobile forms', ['W3C Working Group'], 2023, 'W3C', ['accessibility'], true, { type: 'web', url: 'https://www.w3.org/WAI/tutorials/forms/' });

  return made;
}

/** Takes the sample data out again. The sample people stay, because they are only names. */
export async function removeSampleData(store: CohivraStore, made: SampleManifest): Promise<void> {
  const order: TableName[] = ['meetings', 'pages', 'documents', 'recordings', 'library_references', 'comments', 'tasks', 'sprints', 'projects'];
  for (const table of order) for (const id of made[table] ?? []) await store.remove(table, id);
}
