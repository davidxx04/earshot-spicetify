// NAME: Earshot
// AUTHOR: davidxx04
// DESCRIPTION: Connects the player to Earshot: what plays, the controls and likes, and from the phone your playlists, a search, play, queue and like any song.
// VERSION: 1.0.0

// Earshot (https://github.com/davidxx04/earshot) lets you hear your PC on your phone. This extension talks to it on
// ws://127.0.0.1:8974 with the protocol in https://github.com/davidxx04/earshot/blob/main/docs/PLAYER-BRIDGE.md
// (WebNowPlaying revision 1, plus Earshot's library extension). It replaces the stock webnowplaying.js: turn that one off.

// Everything in its own scope, so a second copy of this file cannot clash with the first one.
(() => {
  class EarshotLink {
    static ADDRESS = 'ws://127.0.0.1:8974';
    static LIKED = 'liked';
    static PAGE = 100;

    socket = null;
    ready = false;
    sent = new Map();
    attempts = 0;
    timer = null;

    constructor() {
      this.connect();
      setInterval(() => this.sendChanges(), 500);
      Spicetify.Player.addEventListener('songchange', () => this.sendChanges());
      Spicetify.Player.addEventListener('onplaypause', () => this.sendChanges());
    }

    // --- Connection ---------------------------------------------------------------------------------------------------

    connect() {
      clearTimeout(this.timer);
      let socket;
      try {
        socket = new WebSocket(EarshotLink.ADDRESS);
      } catch {
        this.retry();
        return;
      }
      this.socket = socket;
      socket.onmessage = (event) => this.onMessage(String(event.data));
      socket.onclose = () => {
        if (this.socket === socket) {
          this.socket = null;
          this.ready = false;
          this.retry();
        }
      };
      socket.onerror = () => socket.close();
    }

    /** Earshot may be closed for hours: wait longer each time, up to half a minute. */
    retry() {
      this.attempts++;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.connect(), Math.min(1000 * this.attempts, 30000));
    }

    send(message) {
      if (this.socket?.readyState === WebSocket.OPEN) {
        this.socket.send(message);
      }
    }

    onMessage(message) {
      if (!this.ready) {
        // Earshot speaks first: "ADAPTER_VERSION x;WNPRLIB_REVISION 1".
        if (message.startsWith('ADAPTER_VERSION ')) {
          this.ready = true;
          this.attempts = 0;
          this.sent.clear();
          this.send('LIBRARY 1');
          this.sendChanges();
        }
        return;
      }
      const space = message.indexOf(' ');
      const key = space < 0 ? message : message.slice(0, space);
      const value = space < 0 ? '' : message.slice(space + 1);
      if (key === 'LIBRARY_ASK') {
        void this.answer(value);
        return;
      }
      try {
        this.obey(key, value);
      } catch (error) {
        this.report(`order ${key}`, error);
      }
      setTimeout(() => this.sendChanges(), 150);
    }

    report(what, error) {
      this.send(`ERRORDEBUG Earshot extension, ${what}: ${error?.message ?? error}`);
    }

    // --- What plays ---------------------------------------------------------------------------------------------------

    obey(key, value) {
      const player = Spicetify.Player;
      switch (key) {
        case 'TOGGLE_PLAYING':
          player.togglePlay();
          break;
        case 'NEXT':
          player.next();
          break;
        case 'PREVIOUS':
          player.back();
          break;
        case 'SET_POSITION':
          player.seek(Number.parseFloat(value.split(':')[1].replace(',', '.')));
          break;
        case 'SET_VOLUME':
          player.setVolume(Number.parseInt(value, 10) / 100);
          break;
        case 'TOGGLE_REPEAT':
          player.toggleRepeat();
          break;
        case 'TOGGLE_SHUFFLE':
          player.toggleShuffle();
          break;
        case 'TOGGLE_THUMBS_UP':
          player.toggleHeart();
          break;
        case 'SET_RATING':
          player.setHeart(Number.parseInt(value, 10) >= 3);
          break;
      }
    }

    state() {
      const player = Spicetify.Player;
      const item = player.data?.item;
      if (!item) {
        return { PLAYER: 'Spotify', STATE: 'STOPPED' };
      }
      const meta = item.metadata ?? {};
      return {
        PLAYER: 'Spotify',
        TITLE: item.name ?? meta.title ?? '',
        ARTIST: names(item.artists) || artistsOf(meta) || meta.album_title || '',
        ALBUM: item.album?.name ?? meta.album_title ?? '',
        COVER: pictureOf(item.album?.images ?? item.images) ?? pictureUrl(meta.image_xlarge_url) ?? '',
        DURATION: time(player.getDuration() / 1000),
        POSITION: time(player.getProgress() / 1000),
        VOLUME: String(Math.round(player.getVolume() * 100)),
        RATING: player.getHeart() ? '5' : '0',
        REPEAT: ['NONE', 'ALL', 'ONE'][player.getRepeat()] ?? 'NONE',
        SHUFFLE: String(Boolean(player.getShuffle())),
        STATE: player.isPlaying() ? 'PLAYING' : 'PAUSED',
      };
    }

    sendChanges() {
      if (!this.ready) {
        return;
      }
      let state;
      try {
        state = this.state();
      } catch (error) {
        this.report('state', error);
        return;
      }
      for (const [key, value] of Object.entries(state)) {
        if (this.sent.get(key) !== value) {
          this.sent.set(key, value);
          this.send(`${key} ${value}`);
        }
      }
    }

    // --- The library --------------------------------------------------------------------------------------------------

    async answer(text) {
      let ask;
      try {
        ask = JSON.parse(text);
      } catch {
        return;
      }
      let result;
      try {
        result = (await this.library(ask)) ?? {};
      } catch (error) {
        this.report(ask.op, error);
        result = { error: String(error?.message ?? error) };
      }
      this.send(`LIBRARY_RESULT ${JSON.stringify({ ...result, id: ask.id })}`);
      setTimeout(() => this.sendChanges(), 300);
    }

    library(ask) {
      switch (ask.op) {
        case 'lists':
          return this.lists();
        case 'tracks':
          return this.tracks(ask.list, ask.offset ?? 0, Math.min(ask.limit ?? EarshotLink.PAGE, EarshotLink.PAGE));
        case 'search':
          return this.search(String(ask.query ?? ''), Math.min(ask.limit ?? 30, 50));
        case 'play':
          return this.play(ask.list ?? null, ask.track ?? null);
        case 'queue':
          return Spicetify.addToQueue([{ uri: ask.track }]).then(() => ({}));
        case 'like':
          return this.like(ask.track, Boolean(ask.liked));
        case 'now':
          return this.now();
        case 'add':
          // The same call the menu "Add to playlist" of the app makes.
          return Spicetify.Platform.PlaylistAPI.add(ask.list, [ask.track], { after: 'end' }).then(() => ({}));
        default:
          throw new Error(`unknown request ${ask.op}`);
      }
    }

    async lists() {
      const liked = await Spicetify.Platform.LibraryAPI.getTracks({ offset: 0, limit: 1 });
      const items = [{ id: EarshotLink.LIKED, name: likedName(), image: null, count: liked?.totalLength ?? null, editable: false }];
      const root = await Spicetify.Platform.RootlistAPI.getContents();
      const walk = (entries) => {
        for (const entry of entries ?? []) {
          if (entry.type === 'folder') {
            walk(entry.items);
          } else if (entry.type === 'playlist' && entry.uri) {
            items.push({
              id: entry.uri,
              name: entry.name,
              image: pictureOf(entry.images),
              count: entry.totalLength ?? null,
              // What the menu "Add to playlist" of the app looks at: own or shared lists.
              editable: Boolean(entry.canAdd),
            });
          }
        }
      };
      walk(root?.items ?? root?.rows);
      return { items };
    }

    async tracks(list, offset, limit) {
      let page;
      let name;
      let image = null;
      if (list === EarshotLink.LIKED) {
        page = await Spicetify.Platform.LibraryAPI.getTracks({ offset, limit });
        name = likedName();
      } else {
        page = await Spicetify.Platform.PlaylistAPI.getContents(list, { offset, limit });
        if (offset === 0) {
          const meta = await Spicetify.Platform.PlaylistAPI.getMetadata(list).catch(() => null);
          name = meta?.name;
          image = pictureOf(meta?.images);
        }
      }
      const items = (page?.items ?? []).filter((t) => t?.uri).map((t) => ({
        id: t.uri,
        title: t.name,
        artist: names(t.artists),
        album: t.album?.name ?? null,
        image: pictureOf(t.album?.images),
        duration: (t.duration?.milliseconds ?? 0) / 1000 || null,
      }));
      await markLiked(items);
      return { name, image, total: page?.totalLength ?? null, items };
    }

    async search(query, limit) {
      const items = (await this.searchInApp(query, limit)) ?? (await this.searchOnline(query, limit));
      await markLiked(items);
      return { items };
    }

    /**
     * The search of the app itself. Its name changes between versions, and the app only knows a query after loading the screen
     * that uses it, so the known ones are tried: the full search first, then the quick search of the search box (which mixes
     * songs with albums and artists, so more are asked for and only songs are kept).
     */
    async searchInApp(query, limit) {
      const definitions = Spicetify.GraphQL?.Definitions ?? {};
      const variables = {
        searchTerm: query,
        offset: 0,
        numberOfTopResults: 5,
        includeAudiobooks: false,
        includeArtistHasConcertsField: false,
        includePreReleases: false,
        includeLocalConcertsField: false,
        includeAuthors: false,
      };
      const ways = [
        { name: 'searchDesktop', limit, items: (data) => data?.searchV2?.tracksV2?.items },
        { name: 'searchTracks', limit, items: (data) => data?.searchV2?.tracksV2?.items },
        { name: 'searchModalResults', limit: 50, top: 50, items: (data) => data?.searchV2?.topResultsV2?.itemsV2 },
      ];
      for (const way of ways) {
        if (!definitions[way.name]) {
          continue;
        }
        try {
          const answer = await Spicetify.GraphQL.Request(definitions[way.name], {
            ...variables,
            limit: way.limit,
            numberOfTopResults: way.top ?? variables.numberOfTopResults,
          });
          const found = way.items(answer?.data);
          if (Array.isArray(found)) {
            return found
              .map((entry) => entry?.item?.data ?? entry?.itemV2?.data)
              .filter((t) => t?.uri?.startsWith('spotify:track:'))
              .slice(0, limit)
              .map((t) => ({
                id: t.uri,
                title: t.name,
                artist: (t.artists?.items ?? []).map((a) => a.profile?.name).filter(Boolean).join(', '),
                album: t.albumOfTrack?.name ?? null,
                image: pictureOf(t.albumOfTrack?.coverArt?.sources),
                duration: (t.duration?.totalMilliseconds ?? 0) / 1000 || null,
              }));
          }
        } catch (error) {
          this.report(`search ${way.name}`, error);
        }
      }
      return null;
    }

    async searchOnline(query, limit) {
      const answer = await Spicetify.CosmosAsync.get(
        `https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}&type=track&limit=${limit}`,
      );
      if (!answer?.tracks) {
        // An error comes back as an answer, for example when too many requests were made.
        throw new Error(`The online search failed: ${answer?.code ?? ''} ${answer?.message ?? answer?.error?.message ?? ''}`.trim());
      }
      return answer.tracks.items.map((t) => ({
        id: t.uri,
        title: t.name,
        artist: names(t.artists),
        album: t.album?.name ?? null,
        image: pictureOf(t.album?.images),
        duration: (t.duration_ms ?? 0) / 1000 || null,
      }));
    }

    /** The song that sounds now, like a song of a list. */
    async now() {
      const item = Spicetify.Player.data?.item;
      if (!item?.uri?.startsWith('spotify:track:')) {
        return { item: null };
      }
      const song = {
        id: item.uri,
        title: item.name ?? item.metadata?.title,
        artist: names(item.artists) || item.metadata?.artist_name || null,
        album: item.album?.name ?? item.metadata?.album_title ?? null,
        image: pictureOf(item.album?.images) ?? pictureUrl(item.metadata?.image_url),
        duration: (item.duration?.milliseconds ?? 0) / 1000 || null,
      };
      await markLiked([song]);
      return { item: song };
    }

    async play(list, track) {
      if (!list) {
        await Spicetify.Player.playUri(track);
        return {};
      }
      const context = list === EarshotLink.LIKED ? `spotify:user:${Spicetify.Platform.username}:collection` : list;
      await Spicetify.Player.playUri(context, {}, track ? { skipTo: { uri: track } } : {});
      return {};
    }

    async like(track, liked) {
      const library = Spicetify.Platform.LibraryAPI;
      await (liked ? library.add({ uris: [track] }) : library.remove({ uris: [track] }));
      const [now] = await library.contains(track);
      return { liked: Boolean(now) };
    }
  }

  // --- Helpers ------------------------------------------------------------------------------------------------------------

  function names(artists) {
    return (artists ?? []).map((a) => a?.name).filter(Boolean).join(', ');
  }

  function artistsOf(meta) {
    const all = [];
    for (let i = 0; meta[i === 0 ? 'artist_name' : `artist_name:${i}`]; i++) {
      all.push(meta[i === 0 ? 'artist_name' : `artist_name:${i}`]);
    }
    return all.join(', ');
  }

  /** A picture of a reasonable size from a list of sizes, as an https address. */
  function pictureOf(images) {
    if (!Array.isArray(images) || images.length === 0) {
      return null;
    }
    const sized = images.filter((i) => i?.url);
    const fit =
      sized.find((i) => (i.width ?? 0) >= 160 && (i.width ?? 0) <= 400) ??
      sized.find((i) => i.label === 'standard' || i.label === 'small') ??
      sized[0];
    return pictureUrl(fit?.url);
  }

  function pictureUrl(url) {
    if (!url) {
      return null;
    }
    if (url.startsWith('https://')) {
      return url;
    }
    const image = /^spotify:image:([0-9a-f]+)$/i.exec(url);
    if (image) {
      return `https://i.scdn.co/image/${image[1]}`;
    }
    const mosaic = /^spotify:mosaic:(.+)$/i.exec(url);
    if (mosaic) {
      return `https://mosaic.scdn.co/300/${mosaic[1].split(':').join('')}`;
    }
    return null;
  }

  async function markLiked(items) {
    const library = Spicetify.Platform.LibraryAPI;
    for (let start = 0; start < items.length; start += 50) {
      const chunk = items.slice(start, start + 50);
      try {
        const liked = await library.contains(...chunk.map((t) => t.id));
        chunk.forEach((t, i) => (t.liked = Boolean(liked[i])));
      } catch {
        // The hearts are left out; the rest of the answer still works.
      }
    }
  }

  function likedName() {
    return navigator.language?.toLowerCase().startsWith('es') ? 'Canciones que te gustan' : 'Liked Songs';
  }

  function time(seconds) {
    const total = Math.max(0, Math.round(seconds || 0));
    const minutes = Math.floor(total / 60);
    const pad = (n) => String(n).padStart(2, '0');
    return minutes < 60 ? `${minutes}:${pad(total % 60)}` : `${Math.floor(minutes / 60)}:${pad(minutes % 60)}:${pad(total % 60)}`;
  }

  // Last, so that everything above exists when it runs: Spicetify may be ready at once when the Marketplace loads it.
  (function earshot() {
    if (!Spicetify?.Player?.origin || !Spicetify.Platform?.LibraryAPI || !Spicetify.CosmosAsync) {
      setTimeout(earshot, 500);
      return;
    }
    // Installed twice (from the Marketplace and by Earshot, say): only the first copy connects.
    if (window.earshotLink) {
      return;
    }
    window.earshotLink = new EarshotLink();
  })();
})();
