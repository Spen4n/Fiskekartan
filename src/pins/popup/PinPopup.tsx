/** Container: wires the data/logic hook to the presentational view (D-48). */
import ReportDialog from '../../moderation/ReportDialog'
import { useModeration } from '../../moderation/ModerationContext'
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../../auth'
import { useViewOnMap } from '../../map/MapNavigationContext'
import { useProfileNavigation } from '../../profile/ProfileNavigationContext'
import PinSpeciesFlow from './PinSpeciesFlow'
import FavouriteAction from '../favourites/FavouriteAction'
import EditPinForm from '../forms/EditPinForm'
import type { KnownPinFields } from './PinPopupContext'
import PinPopupView from './PinPopupView'
import { usePinPopupData } from './usePinPopupData'

export interface PinPopupProps {
  pinId: string
  known?: KnownPinFields
  onClose: () => void
}

export default function PinPopup({ pinId, known, onClose }: PinPopupProps) {
  const {api:reportApi}=useModeration()
  const [report,setReport]=useState<{image:string|null}|null>(null)
  const data = usePinPopupData(pinId, known, onClose)
  const rootRef = useRef<HTMLDivElement>(null)

  // Focus the panel on open so keyboard users start inside it. No focus trap: the global
  // fullscreen button stays reachable with Tab.
  useEffect(() => {
    rootRef.current?.querySelector<HTMLElement>('[data-pin-popup]')?.focus()
  }, [])

  // Escape closes the innermost layer first: delete confirmation, gallery (enlarged image, then
  // grid), then the popup. While the edit dialog is open it handles Escape itself (discard question).
  const { confirmingDelete, deleting, galleryOpen, galleryIndex, editing, cancelDelete, closeGallery, showGalleryGrid, speciesId, back } = data
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || editing) return
      if (speciesId !== null) back()
      else if (confirmingDelete) cancelDelete()
      else if (galleryOpen && galleryIndex !== null) showGalleryGrid()
      else if (galleryOpen) closeGallery()
      else if (!deleting) onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [confirmingDelete, deleting, galleryOpen, galleryIndex, editing, cancelDelete, closeGallery, showGalleryGrid, speciesId, back, onClose])

  // The creator is a link only when the id is known AND a profile view exists (never a dead link).
  const { userId } = useAuth()
  const { profileViewAvailable, openProfile, openOwnProfile } = useProfileNavigation()
  const { available: mapAvailable, viewOnMap } = useViewOnMap()
  const { creatorId, creatorName } = data
  const openCreator =
    profileViewAvailable && creatorId && creatorName
      ? () => {
          onClose()
          if (creatorId === userId) openOwnProfile()
          else openProfile(creatorId, creatorName)
        }
      : undefined

  const publicOriginal = data.pinType === 'normal' && data.visibility === 'public'
  const favouriteAction = userId && (data.isOwner || (publicOriginal && data.creatorId))
    ? <FavouriteAction key={userId + ':' + pinId} pinId={pinId}
        kind={data.pinType === 'favorite' ? 'copy' : data.isOwner ? 'own' : 'foreign'}
        onChanged={saved => {
          if (!saved && data.pinType === 'favorite') onClose()
          else if (!data.isOwner) data.refreshDetails()
        }} />
    : !userId && publicOriginal ? <p className="favourite-action">Sign in through My Profile to save this spot to your favourites.</p> : null
  const editOpen = editing && data.canEdit && data.updatedAt
  const openSpecies = data.speciesId === null ? null : (data.species.find(s => s.id === data.speciesId) ?? null)
  return (
    <div ref={rootRef}>
      <PinPopupView
        status={data.status}
        message={data.message}
        name={data.name}
        description={data.description}
        permitRequired={data.permitRequired}
        permitInfo={data.permitInfo}
        visibility={data.visibility}
        pinType={data.pinType}
        creatorName={data.creatorName}
        onOpenCreatorProfile={openCreator}
        onViewOnMap={
          mapAvailable && data.location && data.status === 'ready'
            ? () => viewOnMap({ ...data.location!, pinId })
            : undefined
        }
        design={data.design}
        favouriteCount={data.showFavouriteCount ? data.favouriteCount : null}
        favouriteAction={favouriteAction}
        onReport={publicOriginal && reportApi && data.status==='ready' ? image=>setReport({image}) : undefined}
        images={data.images}
        species={data.species}
        canSeeNotes={data.canSeeNotes}
        note={data.note}
        canDelete={data.canDelete && data.pinType === 'normal'}
        onDelete={data.canDelete ? data.askDelete : undefined}
        onEdit={data.canEdit ? data.openEdit : undefined}
        editDialog={
          editOpen ? (
            <EditPinForm
              pinId={pinId}
              pinType={data.pinType}
              initial={{
                updatedAt: data.updatedAt!,
                name: data.name,
                permitRequired: data.permitRequired,
                permitInfo: data.permitInfo ?? '',
                description: data.description ?? '',
                note: data.note ?? '',
                speciesIds: data.speciesIds,
                visibility: data.visibility,
              }}
              onSaved={data.reloadAfterEdit}
              onClose={data.closeEdit}
            />
          ) : null
        }
        onClose={onClose}
        onOpenSpecies={data.openSpecies}
        onOpenGallery={data.openGallery}
        speciesView={
          openSpecies ? (
            <PinSpeciesFlow key={openSpecies.id} species={openSpecies} backLabel="Back to fishing spot" onBack={data.back}
              returnFocusSelector={`[data-pin-popup] [data-species-target="${openSpecies.id}"]`} />
          ) : null
        }
        galleryOpen={data.galleryOpen}
        galleryIndex={data.galleryIndex}
        onGalleryIndexChange={data.openGallery}
        onGalleryBack={data.showGalleryGrid}
        onCloseGallery={data.closeGallery}
        confirmDelete={
          data.confirmingDelete
            ? { busy: data.deleting, error: data.deleteError, onConfirm: () => void data.deletePin(), onCancel: data.cancelDelete }
            : null
        }
      />
      {report && publicOriginal && data.status==='ready' && reportApi && <ReportDialog key={(userId??'guest')+pinId+(report.image??'')} name={data.name} photoUrl={data.images.find(i=>i.imageId===report.image)?.url} pin={pinId} image={report.image} close={()=>setReport(null)}/>}
    </div>
  )
}
