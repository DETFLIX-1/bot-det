import { MovieItem, BotSubscriber, BroadcastNotification } from '../src/types.js';

export const INITIAL_MOVIES: MovieItem[] = [
  {
    id: 'm-1',
    title: 'Stree 2: Sarkate Ka Aatank',
    aliases: ['stree 2', 'stree2', 'stree part 2', 'sarkate ka aatank', 'stree'],
    type: 'movie',
    year: 2024,
    genres: ['Horror', 'Comedy'],
    languages: ['Hindi (Original)'],
    rating: 7.7,
    poster: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?w=800&q=80',
    synopsis: 'After the events of Stree, the town of Chanderi is being haunted again. This time by a headless entity named Sarkate who kidnaps modern progressive women. Vicky and his gang team up to defeat it.',
    qualities: [
      { label: '480p SD', size: '480 MB', url: 'https://t.me/share/url?url=https://drive.google.com/file/d/sample-stree2-480p' },
      { label: '720p HD', size: '1.2 GB', url: 'https://t.me/share/url?url=https://drive.google.com/file/d/sample-stree2-720p' },
      { label: '1080p FHD', size: '2.6 GB', url: 'https://t.me/share/url?url=https://drive.google.com/file/d/sample-stree2-1080p' },
      { label: '4K Ultra HD', size: '6.4 GB', url: 'https://t.me/share/url?url=https://drive.google.com/file/d/sample-stree2-4k' }
    ],

    telegramChannelUrl: 'https://t.me/movies_channel_demo',
    downloadsCount: 1420,
    createdAt: new Date().toISOString()
  },
  {
    id: 'm-2',
    title: 'Pushpa 2: The Rule',
    aliases: ['pushpa 2', 'pushpa2', 'pushpa the rule', 'pushpa', 'allu arjun'],
    type: 'movie',
    year: 2024,
    genres: ['Action', 'Thriller', 'Drama'],
    languages: ['Hindi Dubbed', 'Telugu', 'Tamil'],
    rating: 8.1,
    poster: 'https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=800&q=80',
    synopsis: 'Pushpa Raj continues his reign over the red sandalwood smuggling empire while facing fierce opposition from SP Bhanwar Singh Shekhawat.',
    qualities: [
      { label: '480p SD', size: '520 MB', url: 'https://drive.google.com/file/d/pushpa2-480p' },
      { label: '720p HD', size: '1.4 GB', url: 'https://drive.google.com/file/d/pushpa2-720p' },
      { label: '1080p FHD', size: '3.1 GB', url: 'https://drive.google.com/file/d/pushpa2-1080p' },
      { label: '4K HDR', size: '7.8 GB', url: 'https://drive.google.com/file/d/pushpa2-4k' }
    ],

    telegramChannelUrl: 'https://t.me/movies_channel_demo',
    downloadsCount: 2890,
    createdAt: new Date().toISOString()
  },
  {
    id: 's-1',
    title: 'Mirzapur (Season 3)',
    aliases: ['mirzapur', 'mirzapur 3', 'mirzapur season 3', 'guddu bhaiya', 'kaleen bhaiya'],
    type: 'series',
    year: 2024,
    genres: ['Crime', 'Action', 'Drama'],
    languages: ['Hindi (Original)'],
    rating: 8.5,
    poster: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?w=800&q=80',
    synopsis: 'With Kaleen Bhaiya missing and Munna dead, Guddu and Golu stake their claim on the throne of Mirzapur while new alliances and rivalries emerge in the Purvanchal underworld.',
    qualities: [
      { label: 'Full Season 3 (720p Zip)', size: '4.8 GB', url: 'https://drive.google.com/file/d/mirzapur-s3-all-720p' },
      { label: 'Full Season 3 (1080p Zip)', size: '9.2 GB', url: 'https://drive.google.com/file/d/mirzapur-s3-all-1080p' }
    ],
    episodes: [
      {
        season: 3,
        episode: 1,
        title: 'Tetua',
        links: [
          { label: '480p', size: '180 MB', url: 'https://drive.google.com/file/d/mzp-s3-ep1-480p' },
          { label: '720p', size: '450 MB', url: 'https://drive.google.com/file/d/mzp-s3-ep1-720p' },
          { label: '1080p', size: '900 MB', url: 'https://drive.google.com/file/d/mzp-s3-ep1-1080p' }
        ]
      },
      {
        season: 3,
        episode: 2,
        title: 'Manbhed',
        links: [
          { label: '480p', size: '190 MB', url: 'https://drive.google.com/file/d/mzp-s3-ep2-480p' },
          { label: '720p', size: '460 MB', url: 'https://drive.google.com/file/d/mzp-s3-ep2-720p' },
          { label: '1080p', size: '920 MB', url: 'https://drive.google.com/file/d/mzp-s3-ep2-1080p' }
        ]
      },
      {
        season: 3,
        episode: 3,
        title: 'Bhasmasur',
        links: [
          { label: '480p', size: '200 MB', url: 'https://drive.google.com/file/d/mzp-s3-ep3-480p' },
          { label: '720p', size: '480 MB', url: 'https://drive.google.com/file/d/mzp-s3-ep3-720p' }
        ]
      }
    ],

    telegramChannelUrl: 'https://t.me/series_channel_demo',
    downloadsCount: 3410,
    createdAt: new Date().toISOString()
  },
  {
    id: 's-2',
    title: 'Panchayat (Season 3)',
    aliases: ['panchayat', 'panchayat 3', 'panchayat season 3', 'sachiv ji', 'phulera'],
    type: 'series',
    year: 2024,
    genres: ['Comedy', 'Drama'],
    languages: ['Hindi'],
    rating: 8.9,
    poster: 'https://images.unsplash.com/photo-1542204165-65bf26472b9b?w=800&q=80',
    synopsis: 'Abhishek Tripathi navigates village politics, local elections, romance, and his ambition to clear the CAT exam in the quirky village of Phulera.',
    qualities: [
      { label: 'Complete Season 3 (720p)', size: '3.6 GB', url: 'https://drive.google.com/file/d/panchayat-s3-720p' },
      { label: 'Complete Season 3 (1080p)', size: '7.4 GB', url: 'https://drive.google.com/file/d/panchayat-s3-1080p' }
    ],

    telegramChannelUrl: 'https://t.me/series_channel_demo',
    downloadsCount: 1980,
    createdAt: new Date().toISOString()
  },
  {
    id: 'k-1',
    title: 'Squid Game (Season 2)',
    aliases: ['squid game', 'squid game 2', 'squid game season 2', '오징어 게임', 'squid'],
    type: 'kdrama',
    year: 2024,
    genres: ['Thriller', 'Survival', 'Drama'],
    languages: ['Hindi Dubbed', 'Korean (Original)', 'English'],
    rating: 8.4,
    poster: 'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?w=800&q=80',
    synopsis: 'Seong Gi-hun gives up on going to the US and returns with a new resolution. He dives back into the mysterious survival game with new participants competing for 45.6 billion won.',
    qualities: [
      { label: 'Season 2 Pack 720p Hindi Dubbed', size: '3.9 GB', url: 'https://drive.google.com/file/d/squidgame-s2-720p-hindi' },
      { label: 'Season 2 Pack 1080p Multi-Audio', size: '8.1 GB', url: 'https://drive.google.com/file/d/squidgame-s2-1080p-multi' }
    ],

    telegramChannelUrl: 'https://t.me/kdrama_channel_demo',
    downloadsCount: 4210,
    createdAt: new Date().toISOString()
  },
  {
    id: 'k-2',
    title: 'Queen of Tears',
    aliases: ['queen of tears', '눈물의 여왕', 'hong hae in', 'baek hyun woo'],
    type: 'kdrama',
    year: 2024,
    genres: ['Romance', 'Drama', 'Comedy'],
    languages: ['Hindi Dubbed', 'Korean'],
    rating: 8.3,
    poster: 'https://images.unsplash.com/photo-1517604931442-7e0c8ed2963c?w=800&q=80',
    synopsis: 'The queen of department stores and her small-town husband weather a marital crisis until love miraculously begins to bloom again.',
    qualities: [
      { label: 'Batch Episode 1-16 720p Hindi', size: '5.2 GB', url: 'https://drive.google.com/file/d/queen-of-tears-720p' },
      { label: 'Batch Episode 1-16 1080p Dual', size: '11.5 GB', url: 'https://drive.google.com/file/d/queen-of-tears-1080p' }
    ],

    telegramChannelUrl: 'https://t.me/kdrama_channel_demo',
    downloadsCount: 1540,
    createdAt: new Date().toISOString()
  },
  {
    id: 'a-1',
    title: 'Solo Leveling (Season 1 & 2)',
    aliases: ['solo leveling', 'ore dake level up na ken', 'sung jinwoo', 'jinwoo'],
    type: 'anime',
    year: 2024,
    genres: ['Anime', 'Action', 'Fantasy'],
    languages: ['Hindi Dubbed', 'Japanese', 'English'],
    rating: 8.7,
    poster: 'https://images.unsplash.com/photo-1578632767115-351597cf2477?w=800&q=80',
    synopsis: 'In a world where hunters must battle deadly monsters to protect humanity, notoriously weak hunter Sung Jinwoo finds himself in a seemingly endless struggle for survival until a mysterious Quest window appears.',
    qualities: [
      { label: 'Complete Season 1 720p Hindi Dub', size: '2.4 GB', url: 'https://drive.google.com/file/d/sololeveling-s1-720p' },
      { label: 'Complete Season 1 1080p Dual Audio', size: '4.9 GB', url: 'https://drive.google.com/file/d/sololeveling-s1-1080p' }
    ],

    telegramChannelUrl: 'https://t.me/anime_channel_demo',
    downloadsCount: 3820,
    createdAt: new Date().toISOString()
  },
  {
    id: 'm-3',
    title: 'Interstellar',
    aliases: ['interstellar', 'christopher nolan', 'cooper', 'space movie'],
    type: 'movie',
    year: 2014,
    genres: ['Sci-Fi', 'Adventure', 'Drama'],
    languages: ['Hindi Dubbed', 'English'],
    rating: 8.7,
    poster: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=800&q=80',
    synopsis: 'When Earth becomes uninhabitable in the future, a farmer and ex-NASA pilot, Joseph Cooper, is tasked to pilot a spacecraft, along with a team of researchers, to find a new planet for humans.',
    qualities: [
      { label: '720p HD Dual Audio', size: '1.3 GB', url: 'https://drive.google.com/file/d/interstellar-720p' },
      { label: '1080p 10-bit Bluray Dual Audio', size: '3.2 GB', url: 'https://drive.google.com/file/d/interstellar-1080p' },
      { label: '4K IMAX Remux', size: '14.5 GB', url: 'https://drive.google.com/file/d/interstellar-4k-remux' }
    ],

    downloadsCount: 5210,
    createdAt: new Date().toISOString()
  }
];

export const INITIAL_SUBSCRIBERS: BotSubscriber[] = [
  {
    id: 'sub-1789365060037',
    chatId: '8270379920',
    firstName: 'Harsh (༼۝×͜×Ꮋ𝙰֟፝ʀຮʜ≛♛°̥̥̥̥̥̥̥̥༽)',
    username: 'Movie8u',
    joinedAt: '2026-09-14T05:51:00.037Z',
    lastActive: '2026-09-14T05:55:21.082Z',
    requestCount: 5,
    status: 'active'
  }
];

export const INITIAL_BROADCASTS: BroadcastNotification[] = [
  {
    id: 'bc-poll-1',
    title: '📊 Next Weekend Special Release Poll!',
    message: 'Namaste sabhi users! Agle weekend aap konsi movie sabse pehle dekhna chahte hain? Niche diye gaye button par click karke apna vote dein:',
    isPoll: true,
    pollOptions: ['🔥 Pushpa 2: The Rule (Hindi)', '🍿 Stree 2: Sarkate Ka Aatank'],
    pollVotes: [
      {
        chatId: 984712039,
        userName: 'Aman Verma',
        username: '@aman_v',
        optionIndex: 0,
        optionText: '🔥 Pushpa 2: The Rule (Hindi)',
        votedAt: '2026-11-08T10:15:00Z'
      },
      {
        chatId: 871920394,
        userName: 'Rohit Patel',
        username: '@rohit_p',
        optionIndex: 0,
        optionText: '🔥 Pushpa 2: The Rule (Hindi)',
        votedAt: '2026-11-08T10:20:00Z'
      },
      {
        chatId: 748291048,
        userName: 'Pooja Sharma',
        username: '@pooja_sh',
        optionIndex: 1,
        optionText: '🍿 Stree 2: Sarkate Ka Aatank',
        votedAt: '2026-11-08T10:18:00Z'
      },
      {
        chatId: 659102938,
        userName: 'Vikram Singh',
        username: '@vikram_s',
        optionIndex: 1,
        optionText: '🍿 Stree 2: Sarkate Ka Aatank',
        votedAt: '2026-11-08T10:22:00Z'
      }
    ],
    sentAt: '2026-11-08T10:00:00Z',
    recipientCount: 40,
    successCount: 40,
    failedCount: 0,
    status: 'sent'
  },
  {
    id: 'bc-1',
    title: '🔥 Stree 2 Now Available in 4K HDR!',
    message: 'Namaste dosto! Stree 2: Sarkate Ka Aatank is now uploaded in 4K, 1080p, and 720p Hindi audio. Click below to download directly without ads!',
    buttonText: '📥 Download Stree 2',
    buttonUrl: 'https://t.me/movie8u',
    sentAt: '2026-11-07T15:30:00Z',
    recipientCount: 40,
    successCount: 40,
    failedCount: 0,
    status: 'sent'
  }
];
