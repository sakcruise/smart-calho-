import { pauseWakeWord } from '../voice/wake'
import { speak } from '../voice/speak'
import { isMuted } from '../../lib/sound'

/** What a child just did, from smallest to biggest. */
export type Moment = 'tick' | 'almost' | 'morning' | 'afternoon' | 'evening' | 'day' | 'streak' | 'present' | 'goal'
/** Family setting `cheers`: say something for every task, only for the bigger moments, or never out loud. */
export type CheerLevel = 'all' | 'big' | 'off'

// {name} is the child, {n} a number (days in a row), {goal} the reward. Praise is for the doing, never a comparison with anyone.
export const CHEERS: Record<Moment, string[]> = {
  tick: [
    'Nice one, {name}!', 'Go {name}, go!', 'Boom! {name} did it!', 'High five, {name}!', 'Woohoo, {name}!', 'You did it, {name}!',
    'Super work, {name}!', '{name} is on a roll!', 'Tick! Thank you, {name}!', 'Zoom! That was quick, {name}!', 'Brilliant, {name}!',
    'Yes, {name}! Keep going!', 'Hip hip hooray for {name}!', 'Look at you go, {name}!', 'Fantastic, {name}!', 'Ta-da! Well done, {name}!',
    'Great job, {name}!', '{name}, you star!', 'Whoosh! Another one done, {name}!', 'Wow, {name}! That was ace!', 'Bravo, {name}!',
    'Way to go, {name}!', 'Smashed it, {name}!', "That's the way, {name}!", 'Yippee, {name}!',
  ],
  almost: [
    'Just one more to go, {name}!', 'Nearly there, {name}! One left!', 'Ooh, {name}, only one more!', "One more and you've done the lot, {name}!",
    'So close, {name}! Last one!', '{name}, the finish line is right there!', 'Drum roll, {name}! One to go!', 'Keep going, {name}! Just one left!',
  ],
  morning: [
    "Good morning, superstar! {name}, you're all ready!", 'Morning jobs, done! Have a brilliant day, {name}!', "Three, two, one, blast off! {name} is ready to go!",
    "Hooray, {name}! Every morning job is finished!", 'Ding ding ding! {name} is ready for the day!', "What a start, {name}! That's your whole morning list!",
    'Morning mission complete, Captain {name}!', "The sun is up and so is {name}! All done!",
  ],
  afternoon: [
    "All done, {name}! Now it's time to play!", 'After school jobs, finished! Amazing, {name}!', 'Mission complete, {name}! Off you go and have fun!',
    'Hooray for {name}! The whole list is done!', 'Wowzers, {name}! You finished everything!', 'Fanfare, please! {name} has done the lot!',
    "That's every single one, {name}! Enjoy your afternoon!", 'Boom, boom, boom! All ticked, {name}!',
  ],
  evening: [
    'All ready for bed, {name}! Sweet dreams!', 'Bedtime jobs, done! Sleep tight, {name}!', 'Lovely work, {name}! Time for cosy cuddles and a story!',
    'The moon says well done, {name}!', "That's everything, {name}! Snuggle time!", 'Twinkle twinkle, {name} is a star! Good night!',
    'Pyjama power! {name} has finished the lot!', 'Great job today, {name}! Dream of something wonderful!',
  ],
  day: [
    "Everything is done for today! {name}, you're amazing!", 'Wow, wow, wow! {name} finished the whole day!', 'A perfect day! Take a bow, {name}!',
    'Every single task, {name}! That deserves a happy dance!', 'Champion of the day: {name}!', 'The whole list is done! Three cheers for {name}! Hip hip, hooray!',
    'Unbelievable, {name}! All done for today!', '{name}, you did the lot! I am so impressed!',
  ],
  streak: [
    '{n} days in a row, {name}! You are on fire!', "Wow, {name}! That's {n} days in a row!", '{n} days running, {name}! What a streak!',
    'Can you believe it, {name}? {n} days in a row!', 'Hooray, {name}! {n} whole days without missing one!',
  ],
  present: [
    "{name}, there's a present waiting for you!", "Ooh, {name}! You've unlocked a surprise!", 'Surprise, {name}! Tap your present to open it!',
    'Guess what, {name}? You earned a mystery present!',
  ],
  goal: [
    'You did it, {name}! You reached your goal: {goal}!', 'Goal! {name}, you have enough stars for {goal}!', "{name}, all those stars add up to {goal}! Hooray!",
    'Pop the confetti! {name} has earned {goal}!', 'You worked so hard, {name}! {goal} is yours!',
  ],
}

// Every phrase is used once, in a random order, before any comes round again.
const bags = new Map<Moment, number[]>()
const last = new Map<Moment, number>()
export function cheerFor(moment: Moment, name: string, more: { n?: number; goal?: string } = {}): string {
  const all = CHEERS[moment]
  let bag = bags.get(moment)
  if (!bag?.length) {
    bag = all.map((_, i) => i)
    for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]] }
    if (bag.length > 1 && bag[bag.length - 1] === last.get(moment)) bag.unshift(bag.pop()!)
    bags.set(moment, bag)
  }
  const pick = bag.pop()!
  last.set(moment, pick)
  const values: Record<string, string> = { name: name.trim().split(/\s+/)[0] || name, n: String(more.n ?? ''), goal: more.goal ?? 'your reward' }
  return all[pick].replace(/\{(\w+)\}/g, (_, k: string) => values[k])
}

/** Days in a row worth making a fuss about. */
export const streakToCheer = (n: number) => n === 3 || n === 5 || n === 10 || (n > 0 && n % 7 === 0) || (n >= 50 && n % 50 === 0)

/** Say it, after the little tune. "Hey Jarvis" doesn't listen meanwhile, so it never hears itself. */
export function sayCheer(text: string): () => void {
  if (isMuted()) return () => undefined
  let stopped = false
  const id = setTimeout(() => {
    if (stopped || isMuted()) return
    const resume = pauseWakeWord()
    void speak(text).finally(resume)
  }, 550)
  return () => { stopped = true; clearTimeout(id) }
}
