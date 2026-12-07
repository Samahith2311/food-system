// Path routing (no framework). The game itself stays laptop-only; /lunch/* is the phone feature.
const root = document.getElementById('app') as HTMLElement;
const path = location.pathname.replace(/\/+$/, '') || '/';
