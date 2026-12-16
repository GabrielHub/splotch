// Print layers behind the live 3D fighter.
export function poster() {
  let seed = 32
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  function spatter(x: number, y: number, stretch: number, color: string, count: number) {
    let liquid = ''
    for (let i = 0; i < count; ++i) {
      const angle = random() * Math.PI * 2
      const dist = (0.7 + random() * 0.6) * stretch
      const size = Math.pow(random(), 4) * 23 + 1.6
      const len = size * (1 + random() ** 3 * 2.6)
      liquid +=
        '<ellipse transform="translate(' +
        [x + Math.cos(angle) * dist * 1.15, y + Math.sin(angle) * dist] +
        ') rotate(' +
        (angle * 180) / Math.PI +
        ')" rx="' +
        len +
        '" ry="' +
        size +
        '"/>'
    }
    return '<g fill="' + color + '">' + liquid + '</g>'
  }
  document.getElementById('poster')!.innerHTML =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="none">
    <defs>
    <pattern id="dots" width="11" height="11" patternUnits="userSpaceOnUse" patternTransform="rotate(32)"><circle fill="black" cx="5" cy="5" r="2.3"/></pattern>
    <linearGradient id="fade" x1="0" y1="0" x2=".4" y2=".7"><stop stop-color="white"/><stop offset=".58" stop-color="black"/></linearGradient>
    <mask id="fadeout"><rect fill="url(#fade)" width="1600" height="1000"/></mask>
    <path id="ink" d="M1640 -40 1640 615 Q1600 600 1540 621 L1412 676 Q1397 689 1441 685 L1650 657 1412 738 1455 741 Q1406 750 1385 766 Q1368 793 1420 792 L1277 878 Q1200 895 1090 831 L900 876 Q954 820 928 814 Q864 809 740 893 L845 787 Q791 802 616 917 L916 617 Q875 641 728 701 L920 536 Q929 498 828 525 L666 566 Q902 458 863 443 Q838 419 721 443 L944 344 Q957 333 917 323 L840 309 Q930 298 941 254 L909 175 975 232 Q1010 254 1000 207 L974 61 Q1040 185 1081 173 Q1132 160 1289 -68Z"/>
    </defs>
    <rect width="1600" height="1000" mask="url(#fadeout)" fill="url(#dots)" opacity=".11"/>
    <g class="wash" fill="#ffe000">
      <path fill="#16151a" d="M1600 49 1140 449 687 870 913 743 789 861 1643 434Z"/>
      ${spatter(1250, 475, 364, '#18171b', 70)}
      <path fill="#f71967" d="M1600 854 Q1485 762 1385 724 L1134 560 829 802 1175 784 1560 924 1489 856 1620 900Z"/>
      ${spatter(1280, 604, 262, '#f71967', 45)}
      ${spatter(1170, 441, 341, '#ffe000', 98)}
      <use href="#ink"/>
      <path fill="url(#dots)" opacity=".21" d="M1600 327 1350 623 1600 507Z M1044 402 766 644 950 554Z"/>
      <path fill="#fff8d0" d="M1430 193 1593 43 1490 179 1539 167 1348 347 1451 205Z"/>
    </g>
  </svg>`
}
