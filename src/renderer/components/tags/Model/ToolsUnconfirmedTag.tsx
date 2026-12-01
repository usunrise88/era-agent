import { TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { CustomTagProps } from '../CustomTag'
import CustomTag from '../CustomTag'

type Props = {
  size?: number
  showTooltip?: boolean
  showLabel?: boolean
} & Omit<CustomTagProps, 'size' | 'tooltip' | 'icon' | 'color' | 'children'>

export const ToolsUnconfirmedTag = ({ size = 12, showTooltip, showLabel, ...restProps }: Props) => {
  const { t } = useTranslation()
  return (
    <CustomTag
      size={size}
      color="#b45309"
      icon={<TriangleAlert size={size} color="currentColor" className="text-current" />}
      tooltip={showTooltip ? t('models.tools_unconfirmed.tooltip') : undefined}
      {...restProps}>
      {showLabel ? t('models.tools_unconfirmed.label') : ''}
    </CustomTag>
  )
}
