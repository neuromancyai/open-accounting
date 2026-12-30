export const nonce = document.querySelector<HTMLMetaElement>('meta[name="style-nonce"]')!.content;

// Notistack's Goober stylesheet needs the nonce as soon as the module loads.
Object.assign(window, { __nonce__: nonce });
