import React from 'react';
import { StyleSheet, View } from 'react-native';
import { StudyTreeSpecies } from '../types/fitness';

export interface ForestTreeArtProps {
  /** 0 = planted seed, 1 = full grown tree */
  progress: number;
  species?: StudyTreeSpecies;
  withered?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

export const TREE_SPECIES_META: {
  id: StudyTreeSpecies;
  name: string;
  tagline: string;
}[] = [
  { id: 'oak', name: 'Ironwood', tagline: 'Broad canopy' },
  { id: 'pine', name: 'Alpine Pine', tagline: 'Sharp conifer' },
  { id: 'cedar', name: 'Amber Cedar', tagline: 'Sunlit crown' },
  { id: 'bonsai', name: 'Sentinel', tagline: 'Sculpted focus' },
];

export function getGrowthStageLabel(progress: number, withered?: boolean): string {
  if (withered) return 'Withered';
  const p = Math.max(0, Math.min(1, progress));
  if (p < 0.15) return 'Planted Seed';
  if (p < 0.38) return 'Sprouting';
  if (p < 0.68) return 'Young Sapling';
  if (p < 0.96) return 'Rising Canopy';
  return 'Full Crown';
}

const SCALE_MAP = {
  xs: 0.36,
  sm: 0.56,
  md: 0.86,
  lg: 1.12,
};

function getSpeciesPalette(species: StudyTreeSpecies, withered: boolean) {
  if (withered) {
    return {
      trunk: '#4A3C35',
      trunkDark: '#2F2520',
      leafMain: '#6B5C52',
      leafLight: '#85756A',
      leafDeep: '#3E332C',
      accent: '#9E6254',
      soil: '#3D2B22',
      soilRim: '#574135',
    };
  }
  switch (species) {
    case 'pine':
      return {
        trunk: '#5E3D28',
        trunkDark: '#3F2718',
        leafMain: '#3D5A36',
        leafLight: '#6F8C58',
        leafDeep: '#263B22',
        accent: '#A9B87D',
        soil: '#4A3324',
        soilRim: '#6B4C37',
      };
    case 'cedar':
      return {
        trunk: '#694127',
        trunkDark: '#472B19',
        leafMain: '#76824B',
        leafLight: '#B4B97B',
        leafDeep: '#4B572E',
        accent: '#FFE7BD',
        soil: '#4F3524',
        soilRim: '#75533A',
      };
    case 'bonsai':
      return {
        trunk: '#573623',
        trunkDark: '#3A2315',
        leafMain: '#5C7042',
        leafLight: '#94A66D',
        leafDeep: '#364526',
        accent: '#E8C991',
        soil: '#463022',
        soilRim: '#6A4D38',
      };
    case 'oak':
    default:
      return {
        trunk: '#633F28',
        trunkDark: '#432B1D',
        leafMain: '#4F6335',
        leafLight: '#889063',
        leafDeep: '#354024',
        accent: '#FFE7BD',
        soil: '#4A3122',
        soilRim: '#6E4F3A',
      };
  }
}

export const ForestTreeArt: React.FC<ForestTreeArtProps> = ({
  progress,
  species = 'oak',
  withered = false,
  size = 'md',
}) => {
  const s = SCALE_MAP[size];
  const p = Math.max(0, Math.min(1, progress));
  const c = getSpeciesPalette(species, withered);
  const stage = withered
    ? 5
    : p < 0.15
      ? 1
      : p < 0.38
        ? 2
        : p < 0.68
          ? 3
          : p < 0.96
            ? 4
            : 5;

  const boxW = Math.round(140 * s);
  const boxH = Math.round(140 * s);

  const renderCanopy = () => {
    if (withered) {
      // Barren gnarled branches + fallen dry leaves on soil
      return (
        <>
          {/* Main trunk */}
          <View
            style={{
              position: 'absolute',
              bottom: 24 * s,
              width: 12 * s,
              height: 54 * s,
              borderRadius: 5 * s,
              backgroundColor: c.trunk,
              borderLeftWidth: Math.max(1, 2 * s),
              borderLeftColor: c.trunkDark,
            }}
          />
          {/* Left bare limb */}
          <View
            style={{
              position: 'absolute',
              bottom: 58 * s,
              left: 44 * s,
              width: 24 * s,
              height: 5 * s,
              borderRadius: 3 * s,
              backgroundColor: c.trunk,
              transform: [{ rotate: '-32deg' }],
            }}
          />
          {/* Right bare limb */}
          <View
            style={{
              position: 'absolute',
              bottom: 64 * s,
              right: 43 * s,
              width: 26 * s,
              height: 5 * s,
              borderRadius: 3 * s,
              backgroundColor: c.trunk,
              transform: [{ rotate: '28deg' }],
            }}
          />
          {/* Upper twig */}
          <View
            style={{
              position: 'absolute',
              bottom: 76 * s,
              left: 58 * s,
              width: 14 * s,
              height: 4 * s,
              borderRadius: 2 * s,
              backgroundColor: c.trunkDark,
              transform: [{ rotate: '-58deg' }],
            }}
          />
          {/* Dry fallen leaves on soil */}
          <View
            style={{
              position: 'absolute',
              bottom: 22 * s,
              left: 34 * s,
              width: 10 * s,
              height: 5 * s,
              borderRadius: 4 * s,
              backgroundColor: c.accent,
              transform: [{ rotate: '-18deg' }],
            }}
          />
          <View
            style={{
              position: 'absolute',
              bottom: 20 * s,
              right: 36 * s,
              width: 12 * s,
              height: 5 * s,
              borderRadius: 4 * s,
              backgroundColor: c.leafMain,
              transform: [{ rotate: '14deg' }],
            }}
          />
        </>
      );
    }

    // Stage 1: Planted Seed
    if (stage === 1) {
      return (
        <>
          <View
            style={{
              position: 'absolute',
              bottom: 24 * s,
              width: 18 * s,
              height: 14 * s,
              borderRadius: 9 * s,
              backgroundColor: c.accent,
              borderWidth: Math.max(1, 2 * s),
              borderColor: c.trunk,
            }}
          />
          <View
            style={{
              position: 'absolute',
              bottom: 35 * s,
              width: 4 * s,
              height: 10 * s,
              borderRadius: 2 * s,
              backgroundColor: c.leafLight,
            }}
          />
        </>
      );
    }

    // Stage 2: Twin-Leaf Sprout
    if (stage === 2) {
      return (
        <>
          <View
            style={{
              position: 'absolute',
              bottom: 24 * s,
              width: 6 * s,
              height: 28 * s,
              borderRadius: 3 * s,
              backgroundColor: c.leafMain,
            }}
          />
          <View
            style={{
              position: 'absolute',
              bottom: 44 * s,
              left: 48 * s,
              width: 22 * s,
              height: 12 * s,
              borderRadius: 10 * s,
              backgroundColor: c.leafLight,
              transform: [{ rotate: '-28deg' }],
            }}
          />
          <View
            style={{
              position: 'absolute',
              bottom: 46 * s,
              right: 48 * s,
              width: 22 * s,
              height: 12 * s,
              borderRadius: 10 * s,
              backgroundColor: c.leafMain,
              transform: [{ rotate: '28deg' }],
            }}
          />
        </>
      );
    }

    // Stage 3: Young Sapling
    if (stage === 3) {
      return (
        <>
          <View
            style={{
              position: 'absolute',
              bottom: 24 * s,
              width: 10 * s,
              height: 44 * s,
              borderRadius: 4 * s,
              backgroundColor: c.trunk,
            }}
          />
          <View
            style={{
              position: 'absolute',
              bottom: 54 * s,
              width: 48 * s,
              height: 44 * s,
              borderRadius: 24 * s,
              backgroundColor: c.leafMain,
            }}
          />
          <View
            style={{
              position: 'absolute',
              bottom: 66 * s,
              left: 48 * s,
              width: 28 * s,
              height: 26 * s,
              borderRadius: 14 * s,
              backgroundColor: c.leafLight,
            }}
          />
        </>
      );
    }

    // Stages 4 & 5: Rising Canopy / Full Crown (species-specific silhouettes!)
    const full = stage === 5;
    const scaleBoost = full ? 1 : 0.88;

    if (species === 'pine') {
      return (
        <>
          <View
            style={{
              position: 'absolute',
              bottom: 24 * s,
              width: 13 * s,
              height: 36 * s,
              borderRadius: 4 * s,
              backgroundColor: c.trunk,
            }}
          />
          {/* Bottom pine tier */}
          <View
            style={{
              position: 'absolute',
              bottom: 44 * s,
              width: 0,
              height: 0,
              borderLeftWidth: 38 * s * scaleBoost,
              borderRightWidth: 38 * s * scaleBoost,
              borderBottomWidth: 38 * s * scaleBoost,
              borderLeftColor: 'transparent',
              borderRightColor: 'transparent',
              borderBottomColor: c.leafDeep,
            }}
          />
          {/* Middle pine tier */}
          <View
            style={{
              position: 'absolute',
              bottom: 64 * s,
              width: 0,
              height: 0,
              borderLeftWidth: 31 * s * scaleBoost,
              borderRightWidth: 31 * s * scaleBoost,
              borderBottomWidth: 34 * s * scaleBoost,
              borderLeftColor: 'transparent',
              borderRightColor: 'transparent',
              borderBottomColor: c.leafMain,
            }}
          />
          {/* Top pine spire */}
          <View
            style={{
              position: 'absolute',
              bottom: 84 * s,
              width: 0,
              height: 0,
              borderLeftWidth: 22 * s * scaleBoost,
              borderRightWidth: 22 * s * scaleBoost,
              borderBottomWidth: 28 * s * scaleBoost,
              borderLeftColor: 'transparent',
              borderRightColor: 'transparent',
              borderBottomColor: c.leafLight,
            }}
          />
        </>
      );
    }

    if (species === 'bonsai') {
      return (
        <>
          {/* Curved sculpted bonsai trunk */}
          <View
            style={{
              position: 'absolute',
              bottom: 24 * s,
              left: 60 * s,
              width: 14 * s,
              height: 40 * s,
              borderRadius: 6 * s,
              backgroundColor: c.trunk,
              transform: [{ rotate: '-10deg' }],
            }}
          />
          <View
            style={{
              position: 'absolute',
              bottom: 50 * s,
              left: 66 * s,
              width: 10 * s,
              height: 28 * s,
              borderRadius: 5 * s,
              backgroundColor: c.trunkDark,
              transform: [{ rotate: '18deg' }],
            }}
          />
          {/* Left sculpted pad */}
          <View
            style={{
              position: 'absolute',
              bottom: 56 * s,
              left: 24 * s,
              width: 48 * s * scaleBoost,
              height: 22 * s * scaleBoost,
              borderRadius: 12 * s,
              backgroundColor: c.leafDeep,
            }}
          />
          {/* Right sculpted pad */}
          <View
            style={{
              position: 'absolute',
              bottom: 66 * s,
              right: 22 * s,
              width: 44 * s * scaleBoost,
              height: 20 * s * scaleBoost,
              borderRadius: 11 * s,
              backgroundColor: c.leafMain,
            }}
          />
          {/* Crown pad */}
          <View
            style={{
              position: 'absolute',
              bottom: 82 * s,
              width: 58 * s * scaleBoost,
              height: 24 * s * scaleBoost,
              borderRadius: 14 * s,
              backgroundColor: c.leafLight,
            }}
          />
          {full && (
            <View
              style={{
                position: 'absolute',
                bottom: 94 * s,
                left: 56 * s,
                width: 9 * s,
                height: 9 * s,
                borderRadius: 5 * s,
                backgroundColor: c.accent,
              }}
            />
          )}
        </>
      );
    }

    // Oak & Cedar: sturdy trunk + multi-lobed lush crown
    return (
      <>
        <View
          style={{
            position: 'absolute',
            bottom: 24 * s,
            width: 15 * s,
            height: 48 * s,
            borderRadius: 6 * s,
            backgroundColor: c.trunk,
            borderRightWidth: Math.max(1, 3 * s),
            borderRightColor: c.trunkDark,
          }}
        />
        {/* Left branch */}
        <View
          style={{
            position: 'absolute',
            bottom: 52 * s,
            left: 50 * s,
            width: 18 * s,
            height: 6 * s,
            borderRadius: 3 * s,
            backgroundColor: c.trunk,
            transform: [{ rotate: '-35deg' }],
          }}
        />
        {/* Right branch */}
        <View
          style={{
            position: 'absolute',
            bottom: 54 * s,
            right: 50 * s,
            width: 18 * s,
            height: 6 * s,
            borderRadius: 3 * s,
            backgroundColor: c.trunkDark,
            transform: [{ rotate: '35deg' }],
          }}
        />
        {/* Deep rear foliage */}
        <View
          style={{
            position: 'absolute',
            bottom: 56 * s,
            left: 28 * s,
            width: 46 * s * scaleBoost,
            height: 44 * s * scaleBoost,
            borderRadius: 24 * s,
            backgroundColor: c.leafDeep,
          }}
        />
        <View
          style={{
            position: 'absolute',
            bottom: 56 * s,
            right: 28 * s,
            width: 46 * s * scaleBoost,
            height: 44 * s * scaleBoost,
            borderRadius: 24 * s,
            backgroundColor: c.leafDeep,
          }}
        />
        {/* Center main crown */}
        <View
          style={{
            position: 'absolute',
            bottom: 66 * s,
            width: 62 * s * scaleBoost,
            height: 54 * s * scaleBoost,
            borderRadius: 30 * s,
            backgroundColor: c.leafMain,
          }}
        />
        {/* Sunlit upper foliage highlight */}
        <View
          style={{
            position: 'absolute',
            bottom: 84 * s,
            left: 44 * s,
            width: 36 * s * scaleBoost,
            height: 30 * s * scaleBoost,
            borderRadius: 18 * s,
            backgroundColor: c.leafLight,
          }}
        />
        {/* Full-crown golden blossoms / buds */}
        {full && (
          <>
            <View
              style={{
                position: 'absolute',
                bottom: 92 * s,
                left: 50 * s,
                width: 7 * s,
                height: 7 * s,
                borderRadius: 4 * s,
                backgroundColor: c.accent,
              }}
            />
            <View
              style={{
                position: 'absolute',
                bottom: 76 * s,
                right: 42 * s,
                width: 6 * s,
                height: 6 * s,
                borderRadius: 3 * s,
                backgroundColor: c.accent,
              }}
            />
            <View
              style={{
                position: 'absolute',
                bottom: 72 * s,
                left: 40 * s,
                width: 5 * s,
                height: 5 * s,
                borderRadius: 3 * s,
                backgroundColor: c.accent,
              }}
            />
          </>
        )}
      </>
    );
  };

  return (
    <View style={[styles.root, { width: boxW, height: boxH }]}>
      {renderCanopy()}
      {/* Ground / Soil Island */}
      <View
        style={{
          position: 'absolute',
          bottom: 12 * s,
          width: 84 * s,
          height: 18 * s,
          borderRadius: 12 * s,
          backgroundColor: c.soil,
          borderTopWidth: Math.max(1, 3 * s),
          borderTopColor: c.soilRim,
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    justifyContent: 'flex-end',
    position: 'relative',
  },
});
