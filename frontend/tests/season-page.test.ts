import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from '@/App.svelte';
import { formatSigned } from '@/lib/format';
import { isForReal } from '@/lib/verdict';
import { contextFor, fakeApi, league, seasonReport, services } from './helpers';

async function pickSeason(year: string): Promise<void> {
  await userEvent.click(await screen.findByRole('button', { name: /^Season \d{4}$/ }));
  await userEvent.click(screen.getByRole('link', { name: year }));
}

function renderSeason(path: string, leagues = [league({ league_id: 1, years: [2024, 2025] })]) {
  const appServices = services({
    path,
    api: fakeApi({ leagues: async () => leagues, season: async () => seasonReport() }),
  });
  render(App, { context: contextFor(appServices) });
  return appServices;
}

describe('the season page', () => {
  it('opens on the overview with every view one tap away', async () => {
    renderSeason('/leagues/1/2025');

    expect(await screen.findByRole('heading', { name: 'Family League' })).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Season views' });
    expect(within(tabs).getByRole('link', { name: 'Overview' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(
      within(tabs)
        .getAllByRole('link')
        .map((tab) => tab.textContent?.trim()),
    ).toEqual(['Overview', 'Luck', 'Lineups', 'Weekly']);
  });

  it('puts a trophy on the champion and no one else', async () => {
    renderSeason('/leagues/1/2025');

    const header = await screen.findByRole('columnheader', { name: 'Playoffs' });
    const trophies = within(header.closest('table') as HTMLElement).getAllByRole('img', {
      name: 'Champion',
    });

    expect(trophies).toHaveLength(1);
    expect(trophies[0]?.closest('tr')).toHaveTextContent('Team 6');
  });

  it("shows each team's playoff record, with a dash for teams that missed", async () => {
    renderSeason('/leagues/1/2025');

    const header = await screen.findByRole('columnheader', { name: 'Playoffs' });
    const standings = within(header.closest('table') as HTMLElement);
    const playoffs = (name: string) => {
      const row = standings
        .getByRole('link', { name: new RegExp(`^${name}`) })
        .closest('tr') as HTMLElement;
      return within(row).getAllByRole('cell').at(-1)?.textContent?.trim();
    };

    expect(playoffs('Team 6')).toBe('2-0');
    expect(playoffs('Team 5')).toBe('1-1');
    expect(playoffs('Team 3')).toBe('–');
  });

  it('shows strength beside the record in place of points against', async () => {
    renderSeason('/leagues/1/2025');

    const header = await screen.findByRole('columnheader', { name: 'Strength' });
    const standings = within(header.closest('table') as HTMLElement);
    const headers = standings.getAllByRole('columnheader').map((th) => th.textContent?.trim());
    const row = standings.getByRole('link', { name: /^Team 6/ }).closest('tr') as HTMLElement;
    const rating = seasonReport().teams.find((team) => team.name === 'Team 6')?.rating;

    expect(headers.slice(0, 4)).toEqual(['Team', 'Record', 'Strength', 'PF']);
    expect(headers).not.toContain('PA');
    expect(within(row).getAllByRole('cell')[1]?.textContent).toBe(
      formatSigned(rating?.points_above_average ?? Number.NaN),
    );
  });

  it('switches views without leaving the page or fetching the season again', async () => {
    let fetches = 0;
    const appServices = services({
      path: '/leagues/1/2025',
      api: fakeApi({
        leagues: async () => [league({ league_id: 1 })],
        season: async () => {
          fetches += 1;
          return seasonReport();
        },
      }),
    });
    render(App, { context: contextFor(appServices) });

    await userEvent.click(await screen.findByRole('link', { name: 'Weekly' }));

    expect(window.location.pathname).toBe('/leagues/1/2025/weekly');
    expect(
      await screen.findByRole('heading', { name: 'How did the season unfold?' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Weekly' })).toHaveAttribute('aria-current', 'page');
    expect(fetches).toBe(1);
  });

  it('opens straight on a view from its address', async () => {
    renderSeason('/leagues/1/2025/weekly');

    expect(
      await screen.findByRole('heading', { name: 'How did the season unfold?' }),
    ).toBeInTheDocument();
  });

  it('puts words on every team and the stamp only on teams that are for real', async () => {
    renderSeason('/leagues/1/2025');

    const rows = (await screen.findAllByRole('row')).slice(1);
    const chips = rows.map((row) =>
      within(row)
        .getAllByText(/^[\u2713\u25B2\u25BC\u25CF]?\s*(For real|Lucky|Unlucky|Good|Average|Bad)$/)
        .map((chip) => chip.textContent?.replace(/^[\u2713\u25B2\u25BC\u25CF]\s*/, '')),
    );
    expect(chips.every((row) => row.length > 0)).toBe(true);
    expect(chips).toEqual([
      ['Lucky', 'For real'],
      ['Lucky'],
      ['Unlucky', 'For real'],
      ['Average'],
      ['Average'],
      ['Average'],
      ['Unlucky'],
      ['Bad'],
    ]);
  });

  it('leads with the teams that are for real and five season standouts', async () => {
    renderSeason('/leagues/1/2025');

    const hero = (await screen.findByRole('heading', { name: "Who's for real?" })).closest(
      'section',
    );
    expect(
      within(hero as HTMLElement)
        .getAllByRole('listitem')
        .map((item) => item.textContent?.replace(/^\u2713/, '').trim()),
    ).toEqual(['Team 5', 'Team 6']);
    for (const label of ['Luckiest', 'Unluckiest', 'Best manager', 'Top week', 'Steadiest']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it('says what each standout number measures', async () => {
    renderSeason('/leagues/1/2025');

    expect(await screen.findByText('92.5% of optimal points')).toBeInTheDocument();
    expect(screen.getByText('187.9 points in week 12')).toBeInTheDocument();
    expect(screen.getByText('±13.1 points per week')).toBeInTheDocument();
  });

  it('draws one trend point per game played in every standings row', async () => {
    renderSeason('/leagues/1/2025');

    const rows = (await screen.findAllByRole('row')).slice(1);

    expect(rows).toHaveLength(8);
    for (const row of rows) {
      const trend = within(row).getByRole('img', { name: /^Weekly points over 14 games/ });
      expect(trend.querySelector('polyline')?.getAttribute('points')?.split(' ')).toHaveLength(14);
    }
  });

  it('shows the full name of a long-named team in the tiles', async () => {
    const long = 'The Extraordinarily Long-Named Gridiron Gladiators of Springfield';
    const report = seasonReport();
    const renamed = {
      ...report,
      teams: report.teams.map((team) => (isForReal(team) ? { ...team, name: long } : team)),
    };
    render(App, {
      context: contextFor(
        services({
          path: '/leagues/1/2025',
          api: fakeApi({
            leagues: async () => [league({ league_id: 1 })],
            season: async () => renamed,
          }),
        }),
      ),
    });

    expect((await screen.findAllByText(long)).length).toBeGreaterThan(2);
  });

  it('leaves the season to the dropdown when there are several', async () => {
    renderSeason('/leagues/1/2025');

    await screen.findByRole('button', { name: 'Season 2025' });

    expect(screen.getAllByText('2025')).toHaveLength(1);
  });

  it('starts collapsed, and lists every season as a link with the current one marked', async () => {
    renderSeason('/leagues/1/2025');

    const button = await screen.findByRole('button', { name: 'Season 2025' });

    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: '2024' })).not.toBeInTheDocument();

    await userEvent.click(button);

    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: '2025' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('link', { name: '2024' })).not.toHaveAttribute('aria-current');
    expect(
      screen
        .getAllByRole('link', { name: /^\d{4}$/ })
        .map((item) => item.textContent?.replace('✓', '').trim()),
    ).toEqual(['2025', '2024']);
  });

  it('shows the year beside the league as plain text when there is nothing to switch', async () => {
    renderSeason('/leagues/1/2025', [league({ league_id: 1, years: [2025] })]);

    expect(await screen.findByText('2025')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Season/ })).not.toBeInTheDocument();
  });

  it('lets people switch seasons', async () => {
    renderSeason('/leagues/1/2025');

    await pickSeason('2024');

    expect(window.location.pathname).toBe('/leagues/1/2024');
  });

  it('keeps the current view when switching seasons', async () => {
    renderSeason('/leagues/1/2025/lineups');

    await pickSeason('2024');

    expect(window.location.pathname).toBe('/leagues/1/2024/lineups');
  });

  describe('the league menu', () => {
    const TWO = [
      league({ league_id: 1, name: 'Family', years: [2025] }),
      league({ league_id: 2, name: 'Work', years: [2024, 2025] }),
    ];

    it('is the title: one heading, a collapsed button named for the league', async () => {
      renderSeason('/leagues/1/2025', TWO);

      const button = await screen.findByRole('button', { name: 'Family' });

      expect(button).toHaveAttribute('aria-expanded', 'false');
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(screen.queryByRole('link', { name: 'Work' })).not.toBeInTheDocument();
    });

    it('lists every league as a link, marks the current one, and goes to the one picked', async () => {
      renderSeason('/leagues/1/2025', TWO);

      await userEvent.click(await screen.findByRole('button', { name: 'Family' }));

      expect(screen.getByRole('button', { name: 'Family' })).toHaveAttribute(
        'aria-expanded',
        'true',
      );
      expect(screen.getByRole('link', { name: /Family/ })).toHaveAttribute('aria-current', 'true');
      await userEvent.click(screen.getByRole('link', { name: /Work/ }));

      expect(window.location.pathname).toBe('/leagues/2/2025');
      expect(screen.queryByRole('link', { name: /Work/ })).not.toBeInTheDocument();
    });

    it('closes on Escape and gives focus back to the button', async () => {
      renderSeason('/leagues/1/2025', TWO);
      const button = await screen.findByRole('button', { name: 'Family' });
      await userEvent.click(button);

      await userEvent.keyboard('{Escape}');

      expect(button).toHaveAttribute('aria-expanded', 'false');
      expect(button).toHaveFocus();
    });

    it('closes when keyboard focus moves past it', async () => {
      renderSeason('/leagues/1/2025', TWO);
      const button = await screen.findByRole('button', { name: 'Family' });
      await userEvent.click(button);

      await userEvent.tab();
      await userEvent.tab();
      await userEvent.tab();

      expect(button).toHaveAttribute('aria-expanded', 'false');
    });

    it('closes on a click outside it', async () => {
      renderSeason('/leagues/1/2025', TWO);
      const button = await screen.findByRole('button', { name: 'Family' });
      await userEvent.click(button);

      await userEvent.click(document.body);

      expect(button).toHaveAttribute('aria-expanded', 'false');
    });
  });

  it('shows no switchers for a single league with a single season', async () => {
    renderSeason('/leagues/1/2025', [league({ league_id: 1, years: [2025] })]);

    await screen.findByRole('heading', { name: 'Family League' });

    expect(screen.queryByRole('button', { name: /^Season \d{4}$/ })).not.toBeInTheDocument();
  });
});

describe('the app shell', () => {
  it('lets people change the theme from any page', async () => {
    renderSeason('/leagues/1/2025');

    await userEvent.click(await screen.findByRole('button', { name: /Theme: Match system/ }));

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(screen.getByRole('button', { name: /Theme: Dark/ })).toBeInTheDocument();
  });
});

function slowSeason() {
  const release: { resolve: () => void } = { resolve: () => {} };
  const gate = new Promise<void>((resolve) => {
    release.resolve = resolve;
  });
  return { release, gate };
}

describe('switching seasons', () => {
  function renderSlow(leagues = [league({ league_id: 1, years: [2024, 2025] })]) {
    const { release, gate } = slowSeason();
    let first = true;
    const appServices = services({
      path: '/leagues/1/2025',
      api: fakeApi({
        leagues: async () => leagues,
        season: async () => {
          if (first) {
            first = false;
            return seasonReport();
          }
          await gate;
          return seasonReport();
        },
      }),
    });
    render(App, { context: contextFor(appServices) });
    return release;
  }

  it('keeps the league name, tabs and pickers while the next season loads', async () => {
    renderSlow();
    await screen.findByText('Standings');

    await pickSeason('2024');

    expect(await screen.findByRole('status')).toHaveTextContent('Loading the 2024 season');
    expect(screen.getByRole('heading', { name: 'Family League' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Season views' })).toBeInTheDocument();
    expect(screen.queryByText('Standings')).not.toBeInTheDocument();
  });

  it('disables the season picker until the season arrives', async () => {
    const release = renderSlow();
    await screen.findByText('Standings');

    await pickSeason('2024');

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^Season \d{4}$/ })).toBeDisabled(),
    );
    release.resolve();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^Season \d{4}$/ })).toBeEnabled(),
    );
    expect(await screen.findByText('Standings')).toBeInTheDocument();
  });

  it('keeps the tabs usable while loading', async () => {
    renderSlow();
    await screen.findByText('Standings');

    await pickSeason('2024');
    await userEvent.click(screen.getByRole('link', { name: 'Luck' }));

    expect(window.location.pathname).toBe('/leagues/1/2024/luck');
    expect(screen.getByRole('link', { name: 'Luck' })).toHaveAttribute('aria-current', 'page');
  });

  it('loads a skeleton of bar rows on the lineups view', async () => {
    const { release, gate } = slowSeason();
    const appServices = services({
      path: '/leagues/1/2025/lineups',
      api: fakeApi({
        leagues: async () => [league({ league_id: 1, years: [2024, 2025] })],
        season: async () => {
          await gate;
          return seasonReport();
        },
      }),
    });
    const { container } = render(App, { context: contextFor(appServices) });

    await screen.findByRole('status');
    expect(container.querySelectorAll('section.card')).toHaveLength(1);
    expect(container.querySelectorAll('.skeleton').length).toBeGreaterThanOrEqual(9);

    release.resolve();
    expect(
      await screen.findByRole('heading', { name: 'Who sets the best lineup?' }),
    ).toBeInTheDocument();
  });

  it('loads a skeleton shaped like the view it is on', async () => {
    const { release, gate } = slowSeason();
    const appServices = services({
      path: '/leagues/1/2025/luck',
      api: fakeApi({
        leagues: async () => [league({ league_id: 1, years: [2024, 2025] })],
        season: async () => {
          await gate;
          return seasonReport();
        },
      }),
    });
    const { container } = render(App, { context: contextFor(appServices) });

    await screen.findByRole('status');
    expect(container.querySelectorAll('section.card')).toHaveLength(2);

    release.resolve();
    expect(await screen.findByRole('heading', { name: 'Who got the breaks?' })).toBeInTheDocument();
  });

  it('still shows the page when the leagues list cannot be fetched', async () => {
    const appServices = services({
      path: '/leagues/1/2025',
      api: fakeApi({
        leagues: async () => {
          throw new Error('offline');
        },
        season: async () => seasonReport(),
      }),
    });
    render(App, { context: contextFor(appServices) });

    expect(await screen.findByText('Standings')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'League' })).toBeInTheDocument();
  });
});

describe('the standings stamps', () => {
  it('shows a fraud beside its lucky pill and an in-the-hunt team beside its read', async () => {
    const base = seasonReport();
    const report = {
      ...base,
      teams: base.teams.map((team) => {
        if (team.name === 'Team 4') return { ...team, stamp: 'fraud' as const };
        if (team.name === 'Team 2') return { ...team, stamp: 'in_the_hunt' as const };
        return team;
      }),
    };
    const appServices = services({
      path: '/leagues/1/2025',
      api: fakeApi({
        leagues: async () => [league({ league_id: 1 })],
        season: async () => report,
      }),
    });
    render(App, { context: contextFor(appServices) });

    const header = await screen.findByRole('columnheader', { name: 'Verdict' });
    const table = within(header.closest('table') as HTMLElement);
    const pills = (name: string) =>
      (table.getByRole('link', { name }).closest('tr') as HTMLElement).textContent?.replace(
        /\s+/g,
        ' ',
      );

    expect(pills('Team 4')).toMatch(/Lucky\W+Fraud/);
    expect(pills('Team 2')).toMatch(/Average\W+In the hunt/);
  });
});
