# PS5 Interface

Launcher de PC com cara de PS5. Ele não emula nada: só junta os emuladores e jogos que você já tem numa interface de console e abre tudo com o controle — DualSense, DualShock 4 ou Xbox.

![demonstração](docs/media/demo.gif)

![tela de jogos](.store/screenshots/01-tela-de-jogos.png)

## Rodando

Precisa de Node 20 ou mais novo. `npm install` e `npm start` abrem em modo desenvolvimento. `npm run build` gera o instalador NSIS em `dist/`. `npm test` e `npm run lint` também estão lá.

Os dados ficam em `data/`, ao lado do executável — o arquivo `launcher.portable` define isso. O instalador sai zerado; o que está neste repo é o meu estado de uso: os jogos, capas, wallpapers, favoritos e tempo jogado. Login do RetroAchievements não entra no repo.

## Jogos

Tem três jeitos de adicionar: o `.exe` na mão, uma pasta de atalhos ou a detecção automática da Steam. Ao adicionar, o app extrai o ícone do executável e tenta puxar capa e wallpaper. Só ficam os jogos que respondem ao controle, então VALORANT e osu! foram removidos.

Boot, sons e transição de launch são próprios. O desligamento final roda um vídeo no canvas em vez de deixar uma imagem parada na tela.

Licença MIT.
