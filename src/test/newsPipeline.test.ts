import { describe, it, expect } from 'vitest';
import { assessAiContentSignals } from '../../server/newsPipeline/aiClassifier';
import { getAllCuratedChannels, CURATED_YOUTUBE_CHANNELS } from '../../server/newsPipeline/curatedChannels';
import { parseYouTubeRssXml, balanceAndDeduplicateCandidates } from '../../server/newsPipeline/ingestBases';
import { TEN_VERIFICATION_SUBAGENTS } from '../../server/newsPipeline/verificationEngine';
import { createFeedSeed, seededShuffle, isStrictAiArticle, FEED_PAGE_SIZE, computeQueryRelevanceScore } from '@/lib/newsFeedClient';
import type { RawNewsCandidate } from '../../server/newsPipeline/types';

describe('Averia News Pipeline & AI-Only Guardrails', () => {
  it('enforces strict AI-only classification and rejects non-AI human news', () => {
    const aiVideo = assessAiContentSignals({
      title: 'AI-Generated Short Film Made With Sora and Runway Gen-3',
      description: 'An experimental AI-created animation with ElevenLabs synthetic voiceover.',
      sourceName: 'Matt Wolfe',
    });
    expect(aiVideo.qualifiesForAiTab).toBe(true);
    expect(aiVideo.isAiGenerated).toBe(true);

    const aiResearch = assessAiContentSignals({
      title: 'OpenAI and DeepMind Release New Reasoning LLM Benchmarks',
      description: 'Artificial intelligence models evaluated across coding and science tasks.',
      sourceName: 'Two Minute Papers',
      aiHint: true,
    });
    expect(aiResearch.qualifiesForAiTab).toBe(true);
    expect(aiResearch.isAiFocused).toBe(true);

    const normalPolitics = assessAiContentSignals({
      title: 'Parliament Passes Infrastructure Budget Ahead of National Elections',
      description: 'Lawmakers debated highway and rail investments during the afternoon session.',
      sourceName: 'BBC News',
    });
    expect(normalPolitics.qualifiesForAiTab).toBe(false);

    const normalCricket = assessAiContentSignals({
      title: 'IPL Final Match Highlights: Last-Over Thriller in Mumbai',
      description: 'Fans celebrated as the chasing team scored 18 runs in the final over.',
      sourceName: 'NDTV',
    });
    expect(normalCricket.qualifiesForAiTab).toBe(false);
  });

  it('includes curated news, tech, science, education, and AI YouTube channels plus EXTRA_YT_CHANNEL_IDS', () => {
    expect(CURATED_YOUTUBE_CHANNELS.length).toBeGreaterThanOrEqual(30);
    const merged = getAllCuratedChannels(['UCxxxxxxxxxxxxxxxxxxxxxx']);
    expect(merged.some((c) => c.channelId === 'UCxxxxxxxxxxxxxxxxxxxxxx')).toBe(true);
  });

  it('parses YouTube Atom RSS XML into long_video and short_video candidates', () => {
    const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
  <entry>
    <yt:videoId>abc12345678</yt:videoId>
    <title>How Quantum Computers Work Explained #shorts</title>
    <link rel="alternate" href="https://www.youtube.com/shorts/abc12345678"/>
    <author><name>Veritasium</name></author>
    <published>2026-12-01T12:00:00+00:00</published>
    <media:group>
      <media:thumbnail url="https://i.ytimg.com/vi/abc12345678/hqdefault.jpg"/>
      <media:description>Quick explainer on qubits.</media:description>
    </media:group>
  </entry>
  <entry>
    <yt:videoId>xyz98765432</yt:videoId>
    <title>DeepMind AlphaFold 3 Breakthrough Explained</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=xyz98765432"/>
    <author><name>Two Minute Papers</name></author>
    <published>2026-12-01T10:00:00+00:00</published>
    <media:group>
      <media:thumbnail url="https://i.ytimg.com/vi/xyz98765432/hqdefault.jpg"/>
      <media:description>New AI research in structural biology.</media:description>
    </media:group>
  </entry>
</feed>`;

    const items = parseYouTubeRssXml(sampleXml, {
      channelId: 'UCHnyfMqiRRG1u-2MsSQLbXA',
      name: 'Veritasium',
      topic: 'science',
    });

    expect(items).toHaveLength(2);
    expect(items[0].mediaType).toBe('short_video');
    expect(items[0].aiHint).toBe(false);
    expect(items[1].mediaType).toBe('long_video');
    expect(items[1].aiHint).toBe(true);
  });

  it('balances and deduplicates candidates across all 4 media types toward 400 items', () => {
    const candidates: RawNewsCandidate[] = [];
    const types = ['long_video', 'short_video', 'image', 'text'] as const;
    for (const t of types) {
      for (let i = 0; i < 120; i++) {
        candidates.push({
          sourceUrl: `https://example.com/${t}/${i}`,
          title: `Headline ${t} ${i}`,
          description: 'Sample description',
          content: 'Sample content',
          imageUrl: t === 'text' ? null : `https://example.com/img/${i}.jpg`,
          videoId: t.includes('video') ? `vid_${t}_${i}` : null,
          sourceName: 'Example News',
          author: null,
          topic: 'technology',
          mediaType: t,
          ingestionBase: 'newsapi',
          publishedAt: new Date(Date.now() - i * 60_000).toISOString(),
        });
      }
    }
    // Add duplicate URL
    candidates.push({ ...candidates[0] });

    const balanced = balanceAndDeduplicateCandidates(candidates, 400);
    expect(balanced).toHaveLength(400);
    expect(balanced.filter((c) => c.mediaType === 'long_video')).toHaveLength(100);
    expect(balanced.filter((c) => c.mediaType === 'short_video')).toHaveLength(100);
    expect(balanced.filter((c) => c.mediaType === 'image')).toHaveLength(100);
    expect(balanced.filter((c) => c.mediaType === 'text')).toHaveLength(100);
  });

  it('defines all 10 Genesis verification subagents and preserves strict frontend AI-only filtering', () => {
    expect(TEN_VERIFICATION_SUBAGENTS).toHaveLength(10);
    expect(FEED_PAGE_SIZE).toBe(30);

    const seed = createFeedSeed();
    const list = Array.from({ length: 40 }, (_, i) => i);
    const s1 = seededShuffle(list, seed);
    const s2 = seededShuffle(list, seed);
    expect(s1).toEqual(s2);
    expect(new Set(s1).size).toBe(40);

    expect(
      isStrictAiArticle({
        title: 'Local Weather Update: Heavy Rain Expected Tomorrow',
        description: 'Meteorological department issues coastal advisory.',
        source: { id: null, name: 'BBC News' },
      })
    ).toBe(false);

    expect(
      isStrictAiArticle({
        title: 'AI-Created News Anchor Debuts Live Broadcast',
        description: 'Built using generative AI video avatars.',
        source: { id: null, name: 'TechCrunch' },
      })
    ).toBe(true);
  });

  it('strictly scores search relevance, prioritizes exact matches, and excludes unrelated items', () => {
    // Exact or near-exact match
    const pushpaExact = computeQueryRelevanceScore(
      {
        title: 'Pushpa Part 1 Full Movie Hindi Dubbed Allu Arjun',
        description: 'Watch the full action drama Pushpa Part 1.',
      },
      'pushpa part 1',
    );
    expect(pushpaExact).toBeGreaterThan(150);

    // Unrelated movie or topic sharing only one generic token or zero tokens must score 0
    const duneUnrelated = computeQueryRelevanceScore(
      {
        title: 'Dune: Part Three Confirmed by Denis Villeneuve',
        description: 'The sci-fi epic will return with Part Three.',
      },
      'pushpa part 1',
    );
    expect(duneUnrelated).toBe(0);

    const deepseekUnrelated = computeQueryRelevanceScore(
      {
        title: 'DeepSeek Launches Open-Source Reasoning Model',
        description: 'New AI benchmark scores top marks.',
      },
      'pushpa part 1',
    );
    expect(deepseekUnrelated).toBe(0);

    // Complex multi-token queries
    const networkingCourse = computeQueryRelevanceScore(
      {
        title: 'Computer Networking Full Course in One Shot (6 Hours)',
        description: 'Learn TCP/IP, OSI model, routing and protocols.',
      },
      'computer networking full course one shot',
    );
    expect(networkingCourse).toBeGreaterThan(200);

    const worldHistoryUnrelated = computeQueryRelevanceScore(
      {
        title: 'World History One Shot Crash Course for Exams',
        description: 'Ancient and modern civilizations overview.',
      },
      'computer networking full course one shot',
    );
    expect(worldHistoryUnrelated).toBe(0);
  });
});
