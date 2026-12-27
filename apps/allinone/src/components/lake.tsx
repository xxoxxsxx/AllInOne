export function Lake() {
  return (
    <svg className="home-lake" viewBox="0 0 640 220" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="light-dark(#c8dfff, #192b55)" />
          <stop offset=".7" stopColor="light-dark(#fff2db, #655d89)" />
        </linearGradient>
        <linearGradient id="water" x2="0" y2="1">
          <stop stopColor="light-dark(#bedcf6, #334f85)" />
          <stop offset="1" stopColor="light-dark(#87b3ec, #1c3057)" />
        </linearGradient>
        <linearGradient id="mist">
          <stop stopColor="var(--sky-edge)" />
          <stop offset="1" stopColor="var(--sky-edge)" stopOpacity="0" />
        </linearGradient>
        <path id="fir" d="M0 0 -4 12 -2 11 -6 19 -3 18 -8 28 -2 27 -2 32 2 32 2 27 8 28 3 18 6 19 2 11 4 12Z" />
      </defs>
      <path fill="url(#sky)" d="M0 0h640v220H0z" />
      <g fill="light-dark(#fff9db, #f8eddf)">
        <circle cx="462" cy="77" r="45" opacity=".16" />
        <circle cx="462" cy="77" r="33" opacity=".33" />
        <circle cx="462" cy="77" r="23" />
      </g>
      <path fill="currentColor" opacity=".42" d="M258 71q19-7 32-5 15-15 30-5 17-3 29 4l35 6Zm234-26q14-5 24-5 16-10 27-2l38 7Z" />
      <path fill="light-dark(#adc7ed, #4a5686)" d="m70 150 132-47 33 9 83-28 33 10 17-3 50 21 32-8 17 5 63-29 44 9 66-28v100H70Z" />
      <path fill="light-dark(#89afe4, #384a79)" d="m123 158 95-42 64 7 67-15 26 3 43 12 48 8 58-22 28 2 88-34v81Z" />
      <path fill="light-dark(#618fce, #233967)" d="M65 152q157-67 221-37t139 34l68-18 50-4 66-25 31 2v54H65Z" />
      <path fill="url(#water)" d="M0 151h640v69H0z" />
      <path stroke="currentColor" opacity=".62" strokeLinecap="round" strokeWidth="2" d="M396 154h83m-44 4h45m4 0h8m-51 5h17m7 0h5m-23 5h35m-23 6h10m-16 9h20m-13 6h6m-16 8h9m-94-24h22m-93 11h53m4 0h6m-82 13h55m170-15h42m-131 22h26" />
      <path fill="light-dark(#426eb2, #182c52)" d="M640 97q-25 5-46 21t-49 19l-54 18h149Z" />
      <path fill="light-dark(#537fc1, #21365d)" d="M60 115q109-11 166 13t129 34H60Z" />
      <g stroke="light-dark(#365b98, #b9cbff)" strokeWidth="1.6" fill="none" strokeLinecap="round">
        <path d="M373 52q5-1 8 3 2-5 8-6m6-10q4 0 6 3 1-4 5-5m-51 4q3 0 5 2 1-3 4-4" />
      </g>
      <g transform="translate(406 181)">
        <path fill="#fffdf4" d="M0-41V-5h-21Z" />
        <path fill="#ffb67a" d="M3-32 16-5H3Z" />
        <path fill="#243e72" d="M-24-2h44l-6 6h-32Z" />
        <path fill="currentColor" opacity=".36" d="M-17 7h32L2 11H-8Zm6 7H7l-9 3Z" />
      </g>
      <g fill="light-dark(#2d5292, #122240)">
        <path d="M640 142q-32 5-60 27t-56 27l-66 24h182Z" />
        <use href="#fir" transform="translate(541 171) scale(.8)" />
        <use href="#fir" transform="translate(559 151) scale(1.2)" />
        <use href="#fir" transform="translate(575 157)" />
        <use href="#fir" transform="translate(590 121) scale(1.9)" />
        <use href="#fir" transform="translate(609 130) scale(1.3)" />
        <use href="#fir" transform="translate(629 84) scale(2.8)" />
      </g>
      <path fill="url(#mist)" d="M0 0h370v220H0Z" />
    </svg>
  );
}
