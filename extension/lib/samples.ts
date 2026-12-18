import type { Observation } from './metrics';

const at = (h: number, m = 0) =>
  `2026-12-17T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`;

type Required = Pick<
  Observation,
  'postId' | 'authorId' | 'username' | 'verifiedType' | 'followers' | 'createdAt' | 'sampledAt' | 'views'
>;

function make(o: Partial<Observation> & Required): Observation {
  return {
    likes: 0,
    replies: 0,
    retweets: 0,
    replyTotal: 0,
    repliesRead: 0,
    source: 'for-you',
    duplicateRender: false,
    ...o,
  };
}

export const sampleObservations: Observation[] = [
  make({
    postId: 'p1', authorId: 'a1', username: 'lowrise', verifiedType: 'none', followers: 500,
    createdAt: at(11, 50), sampledAt: at(12, 0), views: 5000,
  }),
  make({
    postId: 'p1', authorId: 'a1', username: 'lowrise', verifiedType: 'none', followers: 500,
    createdAt: at(11, 50), sampledAt: at(12, 5), views: 8000,
    likes: 320, replies: 32, retweets: 86, replyTotal: 100, repliesRead: 12,
  }),
  make({
    postId: 'p1', authorId: 'a1', username: 'lowrise', verifiedType: 'none', followers: 500,
    createdAt: at(11, 50), sampledAt: at(12, 5), views: 8000, duplicateRender: true,
  }),
  make({
    postId: 'p2', authorId: 'a2', username: 'quietseed', verifiedType: 'none', followers: 4999,
    createdAt: at(11, 50), sampledAt: at(12, 5), views: 100000,
    likes: 5000, replies: 400, retweets: 900,
  }),
  make({
    postId: 'p3', authorId: 'a3', username: 'exact20', verifiedType: 'none', followers: 1000,
    createdAt: at(11, 50), sampledAt: at(12, 5), views: 20000,
    likes: 900, replies: 80, retweets: 120,
  }),
  make({
    postId: 'p4', authorId: 'a4', username: 'over20', verifiedType: 'blue', followers: 1000,
    createdAt: at(11, 50), sampledAt: at(12, 5), views: 20001,
    likes: 1100, replies: 90, retweets: 140,
  }),
  make({
    postId: 'p5', authorId: 'a5', username: 'brand', verifiedType: 'blue', followers: 100000,
    createdAt: at(6, 0), sampledAt: at(12, 5), views: 400,
    likes: 20, replies: 3, retweets: 6,
  }),
  make({
    postId: 'p6', authorId: 'a6', username: 'swift', verifiedType: 'none', followers: 200,
    createdAt: at(12, 0), sampledAt: at(12, 5), views: 9000,
    likes: 300, replies: 20, retweets: 60,
  }),
  make({
    postId: 'p7', authorId: 'a7', username: 'mega', verifiedType: 'none', followers: 50000,
    createdAt: at(12, 0), sampledAt: at(12, 5), views: 2_000_000,
    likes: 80000, replies: 4000, retweets: 12000,
  }),
  make({
    postId: 'p8', authorId: 'a8', username: 'unknown', verifiedType: 'unknown', followers: null,
    createdAt: at(11, 50), sampledAt: at(12, 5), views: 8000,
    likes: 200, replies: 20, retweets: 40,
  }),
  make({
    postId: 'p9', authorId: 'a9', username: 'zero', verifiedType: 'none', followers: 0,
    createdAt: at(11, 50), sampledAt: at(12, 5), views: 8000,
    likes: 180, replies: 12, retweets: 30,
  }),
  make({
    postId: 'p10', authorId: 'a10', username: 'rising', verifiedType: 'none', followers: 800,
    createdAt: at(11, 50), sampledAt: at(12, 0), views: 1000,
  }),
  make({
    postId: 'p10', authorId: 'a10', username: 'rising', verifiedType: 'none', followers: 800,
    createdAt: at(11, 50), sampledAt: at(12, 5), views: 3000,
    likes: 90, replies: 8, retweets: 15,
  }),
  make({
    postId: 'c1', authorId: 'cb1', username: 'cb1', verifiedType: 'blue', followers: 300,
    createdAt: at(6, 0), sampledAt: at(12, 5), views: 100, source: 'compare-demo',
  }),
  make({
    postId: 'c2', authorId: 'cb2', username: 'cb2', verifiedType: 'blue', followers: 500,
    createdAt: at(6, 0), sampledAt: at(12, 5), views: 300, source: 'compare-demo',
  }),
  make({
    postId: 'c3', authorId: 'cn1', username: 'cn1', verifiedType: 'none', followers: 400,
    createdAt: at(6, 0), sampledAt: at(12, 5), views: 100, source: 'compare-demo',
  }),
  make({
    postId: 'c4', authorId: 'cg1', username: 'cg1', verifiedType: 'business', followers: 900,
    createdAt: at(6, 0), sampledAt: at(12, 5), views: 999, source: 'compare-demo',
  }),
  make({
    postId: 'c5', authorId: 'cu1', username: 'cu1', verifiedType: 'unknown', followers: null,
    createdAt: at(6, 0), sampledAt: at(12, 5), views: 999, source: 'compare-demo',
  }),
];
