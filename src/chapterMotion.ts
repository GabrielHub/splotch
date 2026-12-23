import type { floorCards } from './floorCards'

// Coordinates are on the 800 × 1000 print. Each detail faces along its path.
const drop = `<path fill="#100d15" stroke="#fffaf0" stroke-width="1" d="M-24 0Q-10-1 0-7A9 9 0 1 1 0 7Q-10 1-24 0"/>
  <path fill="white" d="M-5-3Q6-13 11-3Q6-7-5-3"/>
  <path fill="var(--signal)" d="M-5 3Q6 7 12 1Q8 12-5 3"/>`
const leaf = `<path fill="#baff27" stroke="#12120c" stroke-width="2" d="M-23 0Q-9-19 28-6Q2 19-23 0Z"/>
  <path fill="#38870a" d="M-22 0L26-6Q2 17-22 0"/>
  <path fill="none" stroke="#151319" stroke-width="1.6" d="M-32 5Q-10-5 27-6"/>`
const quaver = `<path fill="#110e1b" stroke="#fbf7ee" stroke-width="3" stroke-linejoin="round" d="M-15 8A11 8-20 1 1 6 3V-42Q19-33 18-17Q14-26 10-27V5"/>`
const spark = `<path fill="#ff7924" d="M-50 0L0-5L15 0L0 5Z"/><path fill="#fffdeb" d="M-28 0L2-3L12 0L2 3Z"/>`

// Time and duration are fractions of the chapter reveal, independent of its length.
function arc(path: string, at: number, span: number, size: number) {
  return `<g class="arc" style="offset-path:path('${path}');--at:${at}s;--span:${span}s">
    <g><use href="#fleck" transform="scale(${size})"/></g>
  </g>`
}

type Printed = Exclude<
  keyof typeof floorCards,
  | 'Skittle Alley'
  | 'Bindery'
  | 'Drowned Quarter'
  | 'Color Kitchen'
  | 'Counting House'
  | 'High Court'
  | 'Loose Leaf'
  | 'High Water'
  | 'Clean Sheet'
  | 'Final Proof'
  | 'Lamp House'
>
function details(name: Printed) {
  switch (name) {
    case 'Floodgate':
      return [
        drop,
        arc('M430 786Q647 409 811 784', 0.04, 0.42, 1.2),
        arc('M412 761Q577 517 772 820', 0.09, 0.35, 0.62),
        arc('M377 765Q164 492 53 780', 0.36, 0.4, 0.9),
        arc('M305 761Q177 543 74 748', 0.4, 0.31, 0.48),
        arc('M571 801Q768 470 867 711', 0.61, 0.39, 1.3),
      ]
    case 'Spillway':
      // Bend inward at the lip. The ink leaves the water and disappears into the pipe.
      return [
        drop,
        arc('M495 766C672 542 372 574 403 363', 0, 0.37, 1.25),
        arc('M530 728C642 570 413 536 390 381', 0.04, 0.36, 0.58),
        arc('M296 755C387 641 80 530 297 359', 0.18, 0.38, 0.9),
        arc('M332 760C93 587 458 547 362 340', 0.32, 0.4, 0.65),
        arc('M576 747C747 583 360 512 443 344', 0.47, 0.36, 1),
        arc('M515 755C725 614 431 516 452 342', 0.51, 0.36, 0.5),
        arc('M243 735C29 570 362 573 296 362', 0.62, 0.37, 1.2),
      ]
    case 'Glasshouse':
      return [
        leaf,
        arc('M272 58C683 247 88 365 223 597S583 792 312 1060', -0.3, 1.2, 0.72),
        arc('M495 42C776 206 447 284 699 525S445 833 504 1040', 0.03, 1.12, 1.36),
        arc('M693 241C449 437 858 501 675 662S422 920 647 1029', 0.29, 0.97, 0.51),
      ]
    case 'Type Foundry':
      // Type falls onto the gears twice, throwing hot shards.
      return [
        spark,
        ...[0.12, 0.61].flatMap((at) =>
          Array.from({ length: 12 }, (_, i) => {
            const x = 616 + 510 * Math.cos(i * 2.4)
            const y = 556 + 312 * Math.sin(i * 2.4)
            return arc(
              `M616 556Q${(x + 616) / 2} ${(y + 556) / 2 - 62} ${x} ${y}`,
              at + (i % 3) * 0.02,
              0.21 + (i % 4) * 0.024,
              0.4 + (i % 5) * 0.18,
            )
          }),
        ),
      ]
    case 'Choir Loft':
      // Loose notes run up the staff and vanish into the fermata's eye.
      return [
        quaver,
        arc('M290 900C60 860 60 560 425 296', 0.02, 0.5, 1.3),
        arc('M640 930C420 780 640 520 425 296', 0.16, 0.46, 0.8),
        arc('M760 520C700 640 520 520 425 296', 0.3, 0.46, 1.1),
        arc('M560 610C480 560 470 420 425 296', 0.46, 0.38, 0.7),
        arc('M40 690C120 480 300 420 425 296', 0.55, 0.42, 1),
      ]
    case 'Crown Press':
      // Fresh ink flung off the roller beneath the crown.
      return [
        drop,
        arc('M485 236Q599 85 755 125', 0.03, 0.34, 1.08),
        arc('M514 234Q598 137 710 189', 0.08, 0.33, 0.51),
        arc('M245 183Q128 103 140 -44', 0.34, 0.34, 0.84),
        arc('M483 226Q655 163 662 -43', 0.55, 0.36, 1.18),
        arc('M493 228Q567 169 740 137', 0.58, 0.31, 0.64),
      ]
  }
}

export function chapterMotion(name: Printed) {
  const [shape, ...paths] = details(name)
  return `<svg viewBox="0 0 800 1000"><defs><g id="fleck">${shape}</g></defs>${paths.join('')}</svg>`
}
