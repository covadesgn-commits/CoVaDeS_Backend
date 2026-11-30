const axios = require('axios');

// Get address from coordinates (reverse geocoding)
exports.reverseGeocode = async (latitude, longitude) => {
  try {
    // Using Google Maps Geocoding API
    if (process.env.GOOGLE_MAPS_API_KEY) {
      const response = await axios.get(
        `https://maps.googleapis.com/maps/api/geocode/json?latlng=${latitude},${longitude}&key=${process.env.GOOGLE_MAPS_API_KEY}`
      );

      if (response.data.results && response.data.results.length > 0) {
        const result = response.data.results[0];
        return {
          address: result.formatted_address,
          components: result.address_components
        };
      }
    }

    // Fallback: return coordinates as address
    return {
      address: `${latitude}, ${longitude}`,
      components: []
    };
  } catch (error) {
    console.error('Reverse geocoding error:', error);
    return {
      address: `${latitude}, ${longitude}`,
      components: []
    };
  }
};

// Calculate distance between two points (Haversine formula)
exports.calculateDistance = (lat1, lon1, lat2, lon2) => {
  const R = 6371; // Earth's radius in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c; // Distance in km
};

// Find nearest PME to a location
exports.findNearestPME = async (latitude, longitude, PMEs) => {
  let nearestPME = null;
  let minDistance = Infinity;

  for (const pme of PMEs) {
    if (pme.location && pme.location.coordinates) {
      const [lon, lat] = pme.location.coordinates;
      const distance = exports.calculateDistance(latitude, longitude, lat, lon);
      
      if (distance < minDistance) {
        minDistance = distance;
        nearestPME = pme;
      }
    }
  }

  return { nearestPME, distance: minDistance };
};

// Assign report to PME based on zone
exports.assignPMEToZone = async (zoneId, User) => {
  try {
    const pme = await User.findOne({
      role: 'pme',
      'pmeInfo.site': null,
      'pmeInfo.zone': zoneId,
      isActive: true
    });

    return pme;
  } catch (error) {
    console.error('Error assigning PME to zone:', error);
    return null;
  }
};

