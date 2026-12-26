import { render } from 'ink';
import { execAsync, parseStdoutByLine, spawnGitWithColor } from '../utils/commands';
import { requireStaged } from '../utils/guards';
import { WithProgress } from '../components/withProgress';
import { getArg, getArgList } from '../utils/args';
import { type Item, Picker } from '../components/picker';

export async function coauthor() {
  await requireStaged();
  const [firstArg] = getArgList();
  const hasUsername = firstArg && !firstArg.startsWith('-');
  const username = hasUsername ? firstArg : undefined;
  const message = getArg('-m') ?? getArg('--message');

  // Flow without preselected user
  if (!username) {
    const committers = await getCommiters();
    const choices: Item<Committer>[] = committers.map((comitter): Item<Committer> => ({
      value: comitter,
      label: `${comitter.name} ${comitter.email} (${comitter.commits})`,
    }));

    const onSelect = async ({ value: { name, email } }: Item<Committer>) => {
      await createCoauthorCommit(name, email.slice(1, -1), message);
    };

    render(<Picker items={choices} prompt="Who assisted in this commit?" onSelect={onSelect} />);
    return;
  }

  // Flow with preselected user
  const promise = getUserData(username);

  render(<WithProgress msg="Fetching GitHub user" promise={promise} />);
  const { name, email } = await promise;
  await createCoauthorCommit(name, email, message);
}

type UserData = {
  login: string;
  name: string;
  id: number;
  email: string;
};

async function getUserData(username: string): Promise<UserData> {
  const { stdout } = await execAsync(
    `gh api users/${encodeURIComponent(username)} --jq '{id, login, name}'`
  );
  const user = JSON.parse(stdout.trim()) as {
    id: number;
    login: string;
    name: string | null;
  };
  return {
    ...user,
    name: user.name?.trim() || user.login,
    email: `${user.id}+${user.login}@users.noreply.github.com`,
  };
}

type Committer = {
  name: string;
  email: string;
  commits: number;
};

async function getCommiters(): Promise<Committer[]> {
  const commiters = await parseStdoutByLine('git log --format="%an|<%ae>"');
  const map = new Map<string, Committer>();
  for (const line of commiters) {
    const [name, email] = line.split('|');
    const key = `${name}|${email}`;
    if (!map.has(key)) {
      map.set(key, { name, email, commits: 0 });
    }

    map.get(key)!.commits += 1;
  }
  return [...map.values()].toSorted((a, b) => b.commits - a.commits);
}

async function createCoauthorCommit(name: string, email: string, message?: string) {
  await spawnGitWithColor([
    'commit',
    '--edit',
    '-m',
    message ?? '<insert summary>',
    '-m',
    `Co-authored-by: ${name} <${email}>`,
  ]);
}
