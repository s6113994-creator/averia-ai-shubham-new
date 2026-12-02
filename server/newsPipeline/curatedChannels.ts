export type CuratedChannelTopic = 'news' | 'technology' | 'science' | 'education' | 'ai';

export interface CuratedYouTubeChannel {
  channelId: string;
  name: string;
  topic: CuratedChannelTopic;
  /** True only for dedicated AI-focused / AI-creation channels */
  aiFocused?: boolean;
}

/**
 * Verified YouTube channel IDs for zero-quota RSS ingestion:
 * `https://www.youtube.com/feeds/videos.xml?channel_id=<id>`
 * Covers major global/Indian news, trending technology, science, and meaningful educational learning.
 */
export const CURATED_YOUTUBE_CHANNELS: CuratedYouTubeChannel[] = [
  // ── Major Global & Indian News ──
  { channelId: 'UC16niRr50-MSBwiO3YDb3RA', name: 'BBC News', topic: 'news' },
  { channelId: 'UChqUTb7kYRX8-EiaN3XFrSQ', name: 'Reuters', topic: 'news' },
  { channelId: 'UCNye-wNBqNL5ZzHSJj3l8Bg', name: 'Al Jazeera English', topic: 'news' },
  { channelId: 'UCIALMKvObZNtJ6AmdCLP7Lg', name: 'Bloomberg Television', topic: 'news' },
  { channelId: 'UCvJJ_dzjViJCoLf5uKUTwoA', name: 'CNBC', topic: 'news' },
  { channelId: 'UCknLrEdhRCp1aegoMqRaCZg', name: 'DW News', topic: 'news' },
  { channelId: 'UC_gUM8rL-Lrg6O3adPW9K1g', name: 'WION', topic: 'news' },
  { channelId: 'UCZFMm1mMw0F81Z37aaEzTUA', name: 'NDTV', topic: 'news' },
  { channelId: 'UCJEDFSxHHOW1PpBccdSxOTA', name: 'The Indian Express', topic: 'news' },
  { channelId: 'UCz8QaiQxApLq8sLNcszYyJw', name: 'Firstpost', topic: 'news' },
  { channelId: 'UCupvZG-5ko_eiXAupbDfxWw', name: 'CNN', topic: 'news' },
  { channelId: 'UCoMdktPbSTixAyNGwb-UYkQ', name: 'Sky News', topic: 'news' },
  { channelId: 'UCQfwfsi5VrQ8yKZ-UWmAEFg', name: 'France 24 English', topic: 'news' },

  // ── Trending & New Technology ──
  { channelId: 'UCBJycsmduvYEL83R_U4JriQ', name: 'Marques Brownlee', topic: 'technology' },
  { channelId: 'UCddiUEpeqJcYeBxX1IVBKvQ', name: 'The Verge', topic: 'technology' },
  { channelId: 'UCXuqSBlHAE6Xw-yeJA0Tunw', name: 'Linus Tech Tips', topic: 'technology' },
  { channelId: 'UCsBjURrPoezykLs9EqgamOA', name: 'Fireship', topic: 'technology' },
  { channelId: 'UC4QZ_LsYcvcq7qOsOhpAX4A', name: 'ColdFusion', topic: 'technology' },
  { channelId: 'UC9-y-6csu5WGm29I7JiwpnA', name: 'Computerphile', topic: 'technology' },

  // ── Science, Space & Meaningful Educational Learning ──
  { channelId: 'UCsXVk37bltHxD1rDPwtNM8Q', name: 'Kurzgesagt – In a Nutshell', topic: 'education' },
  { channelId: 'UCHnyfMqiRRG1u-2MsSQLbXA', name: 'Veritasium', topic: 'science' },
  { channelId: 'UCZYTClx2T1of7BRZ86-8fow', name: 'SciShow', topic: 'science' },
  { channelId: 'UCLA_DiR1FfKNvjuUpBHmylQ', name: 'NASA', topic: 'science' },
  { channelId: 'UC6107grRI4m0o2-emgoDnAA', name: 'SmarterEveryDay', topic: 'science' },
  { channelId: 'UCY1kMZp36IQSyNx_9h4mpCg', name: 'Mark Rober', topic: 'science' },
  { channelId: 'UCYO_jab_esuFRV4b17AJtAw', name: '3Blue1Brown', topic: 'education' },
  { channelId: 'UC8butISFwT-Wl7EV0hUK0BQ', name: 'freeCodeCamp.org', topic: 'education' },
  { channelId: 'UCEBb1b_L6zDS3xTUrIALZOw', name: 'MIT OpenCourseWare', topic: 'education' },
  { channelId: 'UCX6b17PVsYBQ0ip5gyeme-Q', name: 'CrashCourse', topic: 'education' },
  { channelId: 'UCsooa4yRKGN_zEE8iknghZA', name: 'TED-Ed', topic: 'education' },
  { channelId: 'UC4a-Gbdw7vOaccHmFo40b9g', name: 'Khan Academy', topic: 'education' },

  // ── Dedicated AI-Focused & AI Research/Creation Channels ──
  { channelId: 'UCbfYPyITQ-7l4upoX8nvctg', name: 'Two Minute Papers', topic: 'ai', aiFocused: true },
  { channelId: 'UCawZsQWqfGSbCI5yjkdVkTA', name: 'Matt Wolfe', topic: 'ai', aiFocused: true },
  { channelId: 'UChpleBmo18P08aKCIgti38g', name: 'AI Explained', topic: 'ai', aiFocused: true },
  { channelId: 'UCXZCJLdBC09xxGZ6gcdrc6A', name: 'OpenAI', topic: 'ai', aiFocused: true },
  { channelId: 'UCP7jMXSY2xbc3KCAE0MHQ-A', name: 'Google DeepMind', topic: 'ai', aiFocused: true },
  { channelId: 'UCrDwWp7EBBv4NwvScIpBDOA', name: 'Anthropic', topic: 'ai', aiFocused: true },
  { channelId: 'UCXUPKJO5MZQN11PqgIvyuvQ', name: 'Andrej Karpathy', topic: 'ai', aiFocused: true },
];

export function getAllCuratedChannels(extraIds: string[] = []): CuratedYouTubeChannel[] {
  const seen = new Set(CURATED_YOUTUBE_CHANNELS.map((c) => c.channelId));
  const merged = [...CURATED_YOUTUBE_CHANNELS];
  for (const id of extraIds) {
    const clean = id.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      merged.push({
        channelId: clean,
        name: `YouTube Channel (${clean.slice(0, 8)})`,
        topic: 'news',
      });
    }
  }
  return merged;
}

export function buildYouTubeRssUrl(channelId: string): string {
  return `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
}
