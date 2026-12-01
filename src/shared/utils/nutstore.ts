import { getActiveBrand } from './brand'

export const NUTSTORE_HOST = 'https://dav.jianguoyun.com/dav'

/** Nutstore's sign-in returns over cherrystudio://, which only the Cherry build registers. */
export function canSignInToNutstore(): boolean {
  return getActiveBrand().protocolScheme === 'cherrystudio'
}
