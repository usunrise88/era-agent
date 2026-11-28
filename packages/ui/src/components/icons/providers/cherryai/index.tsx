import type { CompoundIcon, CompoundIconProps } from '../../types'
import { CherryaiAvatar } from './avatar'
import { CherryaiLight } from './light'

const Cherryai = ({ variant, className, ...props }: CompoundIconProps) => {
  if (variant === 'light') return <CherryaiLight {...props} className={className} />
  return <CherryaiLight {...props} className={className} />
}

export const CherryaiIcon: CompoundIcon = /*#__PURE__*/ Object.assign(Cherryai, {
  Avatar: CherryaiAvatar,
  colorPrimary: '#ff5f5f'
})

export default CherryaiIcon
