import styled from '@emotion/styled'
import { Card } from '../../design-system/Card/Card'
import { radius } from '../../design-system/radius'
import { shadow } from '../../design-system/shadow'
import { spacing } from '../../design-system/spacing'

// Shared between BoardPage and BuySellBoardPage — both boards open with the same
// colored-icon-badge title row and skeleton-card loading state, previously defined
// identically in each page's own .style.ts.
export const TitleRow = styled.div`
  display: flex;
  align-items: center;
  gap: ${spacing.sm};

  h1 {
    margin: 0;
  }
`

export const TitleIconBadge = styled.span<{ $color: string }>`
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: ${radius.md};
  background: ${({ $color }) => `${$color}1F`};
  color: ${({ $color }) => $color};
  font-size: 15px;
`

export const SkeletonCard = styled(Card)`
  display: flex;
  flex-direction: column;
  gap: 8px;
  box-shadow: ${shadow.card};
`
