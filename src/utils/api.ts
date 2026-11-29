import {
    GearProps,
    MemberProfileComment,
    MemberProfileResponse,
    MemberProps,
    NewGearProps,
    NewMemberProfileComment,
    NewReservationProps,
    NewTripComment,
    NewTripProps,
    ReservationProps,
    NewMemberProps,
    StaffProps,
    NewStaffProps,
    IdentityProps,
    StaffProfile,
    TripComment,
    TripProps,
    UpdateTripProps,
    EmailTemplate,
    WelcomeEmailSettings
} from "./types";
import axios from "axios";

import {isIdentityProps, parseJwt} from "./utils";
import {LinkGroupType} from "src/data/links";
import {
    expireSession,
    getStoredToken,
    isValidJwtFormat,
    SessionExpiredError,
    setStoredToken
} from "./auth";

const baseURL = import.meta.env.PROD
    ? import.meta.env.EXC_BACKEND_LIVE_URL
    : import.meta.env.EXC_BACKEND_LOCAL_URL;

// Any 401 means the session is no longer valid: clear it and log out globally.
// The Google login exchange is excluded since there is no session yet at that point.
axios.interceptors.response.use(
    (response) => response,
    (error) => {
        const url: string = error.config?.url || "";
        if (error.response?.status === 401 && !url.includes("/api/v1/auth/google")) {
            expireSession();
            return Promise.reject(new SessionExpiredError());
        }
        return Promise.reject(error);
    }
);

// Never send a request with a missing or malformed token ("Bearer undefined").
const authConfig = () => {
    const token = getStoredToken();
    if (!token) {
        expireSession();
        throw new SessionExpiredError();
    }
    return {headers: {Authorization: `Bearer ${token}`}};
};

const toUnixMs = (value: number | string | null | undefined): number | null => {
    if (value === null || value === undefined) return null;
    if (typeof value === "number") return value;
    const parsed = new Date(value).getTime();
    return Number.isNaN(parsed) ? null : parsed;
};

const normalizeTripComment = (comment: TripComment): TripComment => ({
    ...comment,
    category: comment.category || "general",
    created_at: toUnixMs(comment.created_at) || 0,
    updated_at: toUnixMs(comment.updated_at) || 0,
    target_member_id: comment.target_member_id || null,
    author_member_id: comment.author_member_id || null,
    author_name: comment.author_name || null
});

const normalizeTrip = (trip: TripProps): TripProps => ({
    ...trip,
    trip_date: toUnixMs(trip.trip_date) || 0,
    end_date: toUnixMs(trip.end_date),
    created_at: toUnixMs(trip.created_at) || 0,
    updated_at: toUnixMs(trip.updated_at) || 0,
    location: trip.location || null,
    description: trip.description || null,
    member_participants: (trip.member_participants || []).map((participant) => ({
        ...participant,
        comment: participant.comment || null,
        added_at: toUnixMs(participant.added_at) || 0,
        memberDetails: participant.memberDetails
            ? {
                  ...participant.memberDetails,
                  phone_number: participant.memberDetails.phone_number || null
              }
            : undefined
    })),
    staff_participants: (trip.staff_participants || []).map((participant) => ({
        ...participant,
        comment: participant.comment || null,
        added_at: toUnixMs(participant.added_at) || 0
    })),
    comments: (trip.comments || []).map(normalizeTripComment)
});

const normalizeMemberProfileComment = (
    comment: MemberProfileComment
): MemberProfileComment => ({
    ...comment,
    category: comment.category || "general",
    created_at: toUnixMs(comment.created_at) || 0,
    updated_at: toUnixMs(comment.updated_at) || 0,
    author_member_id: comment.author_member_id || null,
    author_name: comment.author_name || null
});

const normalizeMemberProfileResponse = (
    response: MemberProfileResponse
): MemberProfileResponse => ({
    ...response,
    member: {
        ...response.member,
        phone_number: response.member.phone_number || null,
        membership_expiration_date: toUnixMs(response.member.membership_expiration_date),
        join_datetime: toUnixMs(response.member.join_datetime) || 0,
        notes: response.member.notes || null,
        profile_comments: (response.member.profile_comments || []).map(
            normalizeMemberProfileComment
        )
    },
    rental_history: (response.rental_history || []).map((item) => ({
        ...item,
        due_date: toUnixMs(item.due_date) || 0,
        last_contacted: toUnixMs(item.last_contacted),
        checked_out_gear_details: item.checked_out_gear_details || [],
        checked_in_gear_details: item.checked_in_gear_details || []
    })),
    trip_history: (response.trip_history || []).map(normalizeTrip),
    staff_profile: response.staff_profile || null
});

function handleApiErrors(item: string, error: any): void {
    if (error instanceof SessionExpiredError) throw error;
    if (error.response) {
        switch (error.response.status) {
            case 403:
                throw new Error(`You don't have permission to interact with ${item} data.`);
            case 404:
                throw new Error(`No ${item} data found.`);
            case 500:
                throw new Error("Internal server error. Please try again later.");
            case 400:
                throw new Error("Invalid Credentials.");
            default:
                throw new Error("An unexpected error occurred. Please try again.");
        }
    } else {
        if (error.message) {
            throw error;
        } else {
            throw new Error(`Failed to interact with ${item} data.`);
        }
    }
}

export async function getMembers(): Promise<MemberProps[]> {
    try {
        const response = await axios.get(`${baseURL}/api/v1/members`, authConfig());

        if (response.data && response.data.data) {
            return response.data.data;
        } else {
            throw new Error("No members data received from the server.");
        }
    } catch (error: any) {
        handleApiErrors("member", error);
        throw new Error("An unexpected error occurred in getMembers."); // never gets triggered, here for type safety
    }
}

export async function getMemberById(id: string): Promise<MemberProps> {
    try {
        const response = await axios.get(`${baseURL}/api/v1/members/${id}`, authConfig());

        if (response.data && response.data.data) {
            return response.data.data;
        } else {
            // Throw an error if the response data is not as expected
            throw new Error("Error while refetching member data.");
        }
    } catch (error: any) {
        console.error("Error fetching member by ID:", error);
        throw error;
    }
}

export async function getMemberProfile(memberId: string): Promise<MemberProfileResponse> {
    try {
        const response = await axios.get(`${baseURL}/api/v1/members/${memberId}/profile`, authConfig());

        if (response.data && response.data.data) {
            return normalizeMemberProfileResponse(response.data.data as MemberProfileResponse);
        }

        throw new Error("No member profile data received from the server.");
    } catch (error: any) {
        handleApiErrors("member profile", error);
        throw new Error("An unexpected error occurred in getMemberProfile.");
    }
}

export async function addMemberProfileComment(
    memberId: string,
    newComment: NewMemberProfileComment
): Promise<MemberProfileComment> {
    try {
        const response = await axios.post(
            `${baseURL}/api/v1/members/${memberId}/comments`,
            newComment,
            authConfig()
        );

        if (response.data && response.data.data) {
            return normalizeMemberProfileComment(response.data.data as MemberProfileComment);
        }

        throw new Error("No profile comment data received from the server.");
    } catch (error: any) {
        handleApiErrors("member profile comment", error);
        throw new Error("An unexpected error occurred while adding a profile comment.");
    }
}

export async function updateMemberProfileComment(
    memberId: string,
    commentId: string,
    updates: Partial<NewMemberProfileComment>
): Promise<MemberProfileComment> {
    try {
        const response = await axios.patch(
            `${baseURL}/api/v1/members/${memberId}/comments/${commentId}`,
            updates,
            authConfig()
        );

        if (response.data && response.data.data) {
            return normalizeMemberProfileComment(response.data.data as MemberProfileComment);
        }

        throw new Error("No profile comment data received from the server.");
    } catch (error: any) {
        handleApiErrors("member profile comment", error);
        throw new Error("An unexpected error occurred while updating a profile comment.");
    }
}

export async function getReservations(): Promise<ReservationProps[]> {
    try {
        const response = await axios.get(`${baseURL}/api/v1/reservations`, authConfig());

        if (response.data && response.data.data) {
            return response.data.data;
        } else {
            throw new Error("No reservations data received from the server.");
        }
    } catch (error: any) {
        handleApiErrors("reservation", error);
        throw new Error("An unexpected error occurred in getReservations."); // never gets triggered, here for type safety
    }
}

export async function getGear(): Promise<GearProps[]> {
    try {
        const response = await axios.get(`${baseURL}/api/v1/gear`, authConfig());

        if (response.data && response.data.data) {
            return response.data.data;
        } else {
            throw new Error("No gear data received from the server.");
        }
    } catch (error: any) {
        handleApiErrors("gear", error);
        throw new Error("An unexpected error occurred in getGear."); // never gets triggered, here for type safety
    }
}

export async function getGearById(id: string): Promise<GearProps> {
    try {
        const response = await axios.get(`${baseURL}/api/v1/gear/${id}`, authConfig());

        if (response.data && response.data.data) {
            return response.data.data as GearProps;
        } else {
            throw new Error("Error while fetching gear data.");
        }
    } catch (error: any) {
        console.error("Error fetching gear by ID:", error);
        throw error;
    }
}

export async function getReservationById(id: string): Promise<ReservationProps> {
    try {
        const response = await axios.get(`${baseURL}/api/v1/reservations/${id}`, authConfig());

        if (response.data && response.data.data) {
            return response.data.data as ReservationProps;
        } else {
            throw new Error("Error while fetching reservation data.");
        }
    } catch (error: any) {
        console.error("Error fetching reservation by ID:", error);
        throw error;
    }
}

export async function updateGear(updatedGear: GearProps): Promise<GearProps> {
    const copiedGear = {...updatedGear};
    delete copiedGear.reservationDetails;
    delete copiedGear.memberDetails;

    const url = `${baseURL}/api/v1/gear/${copiedGear._id}`;

    try {
        const response = await axios.patch(url, copiedGear, authConfig());

        if (response.data && response.data.data) {
            return response.data.data;
        } else {
            // Handle the case where the response does not have the expected data format
            throw new Error();
        }
    } catch (error: any) {
        // Rethrow the error to be handled by the caller
        throw new Error(error.response?.data?.error || "Failed to update gear.");
    }
}

export async function updateReservation(
    updatedReservation: ReservationProps
): Promise<ReservationProps> {
    const copiedReservation = {...updatedReservation};
    delete copiedReservation.memberDetails;

    const url = `${baseURL}/api/v1/reservations/${copiedReservation._id}`;

    try {
        const response = await axios.patch(url, copiedReservation, authConfig());

        if (response.data && response.data.data) {
            return response.data.data;
        } else {
            throw new Error();
        }
    } catch (error: any) {
        // Rethrow the error with a meaningful message, possibly including server-provided error information
        if (error instanceof SessionExpiredError) throw error;
        throw new Error(error.response?.data?.error || "Failed to update reservation.");
    }
}

// Sets last_contacted to now (server time) on every given reservation
export async function markReservationsContacted(
    reservationIds: string[]
): Promise<{modifiedCount: number; last_contacted: number}> {
    try {
        const response = await axios.patch(
            `${baseURL}/api/v1/reservations/bulk-last-contacted`,
            {ids: reservationIds},
            authConfig()
        );

        if (response.data && response.data.data) {
            return response.data.data;
        } else {
            throw new Error("Server error while updating last contacted.");
        }
    } catch (error: any) {
        if (error instanceof SessionExpiredError) throw error;
        throw new Error(error.response?.data?.error || "Failed to update last contacted.");
    }
}

export type OverdueEmailResult = {name: string; email: string; gear_names: string[]};
export type SendOverdueEmailsResult = {
    sent: OverdueEmailResult[];
    failed: (OverdueEmailResult & {error: string})[];
    skipped_gear_count: number;
};

// Emails each member with overdue gear among the selected items (one email per member) from
// gear@excursionclubucsb.org, and sets last contacted on the emailed reservations
export async function sendOverdueGearEmails(gearIds: string[]): Promise<SendOverdueEmailsResult> {
    try {
        const response = await axios.post(
            `${baseURL}/api/v1/gear/send-overdue-emails`,
            {ids: gearIds},
            authConfig()
        );

        if (response.data && response.data.data) {
            return response.data.data;
        } else {
            throw new Error("Server error while sending overdue emails.");
        }
    } catch (error: any) {
        if (error instanceof SessionExpiredError) throw error;
        throw new Error(error.response?.data?.error || "Failed to send overdue emails.");
    }
}

export async function updateMember(updatedMember: MemberProps): Promise<MemberProps> {
    const copiedMember = {...updatedMember};

    const url = `${baseURL}/api/v1/members/${copiedMember._id}`;

    try {
        const response = await axios.patch(url, copiedMember, authConfig());

        if (response.data && response.data.data) {
            return response.data.data;
        } else {
            throw new Error();
        }
    } catch (error: any) {
        // Rethrow the error with a meaningful message, possibly including server-provided error information
        if (error instanceof SessionExpiredError) throw error;
        throw new Error(error.response?.data?.error || "Failed to update member.");
    }
}

export async function deleteGearItems(ids: string[]): Promise<number> {
    try {
        const response = await axios.delete(`${baseURL}/api/v1/gear/bulk-delete`, {
            data: {ids},
            ...authConfig()
        });

        if (response.data && response.data.data) {
            const deletedCount: number = response.data.data;
            return deletedCount;
        } else {
            throw new Error("No gear data received from the server.");
        }
    } catch (error: any) {
        handleApiErrors("gear", error);
        throw new Error("An unexpected error occurred in deleteGearItems.");
    }
}

export async function deleteMembers(ids: string[]): Promise<number> {
    try {
        const response = await axios.delete(`${baseURL}/api/v1/members/bulk-delete`, {
            data: {ids},
            ...authConfig()
        });

        if (response.data && response.data.data) {
            const deletedCount: number = response.data.data;
            return deletedCount;
        } else {
            throw new Error("No gear data received from the server.");
        }
    } catch (error: any) {
        handleApiErrors("member", error);
        throw new Error("An unexpected error occurred in deleteMembers."); // never gets triggered, here for type safety
    }
}

export async function addGear(newGearData: NewGearProps): Promise<GearProps> {
    try {
        const response = await axios.post(`${baseURL}/api/v1/gear`, newGearData, authConfig());

        if (response.data && response.data.data) {
            return response.data.data;
        } else {
            throw new Error("Gear data not received from the server.");
        }
    } catch (error: any) {
        handleApiErrors("gear", error);
        throw new Error("An unexpected error occurred while adding gear.");
    }
}

export async function addMember(newMemberData: NewMemberProps): Promise<MemberProps> {
    try {
        const response = await axios.post(`${baseURL}/api/v1/members`, newMemberData, authConfig());

        if (response.data?.data?._id) {
            const addedMember: MemberProps = response.data.data;

            try {
                await sendWelcomeEmail(addedMember.email, addedMember.name);
            } catch (error: any) {
                console.error("Error sending welcome email:", error.message);
            }

            return addedMember;
        } else {
            throw new Error("Member data not received from the server.");
        }
    } catch (error: any) {
        if (error instanceof SessionExpiredError) throw error;
        // Surface the backend's message (e.g. missing emergency contact, duplicate member)
        if (error.response?.data?.error) {
            throw new Error(error.response.data.error);
        }
        handleApiErrors("member", error);
        throw new Error("An unexpected error occured.");
    }
}

export async function addReservation(
    newReservationData: NewReservationProps
): Promise<ReservationProps> {
    try {
        const response = await axios.post(`${baseURL}/api/v1/reservations`, newReservationData, authConfig());

        if (response.data && response.data.data) {
            return response.data.data;
        } else {
            throw new Error("Reservation data not received from the server.");
        }
    } catch (error: any) {
        handleApiErrors("reservation", error);
        throw new Error("An unexpected error occurred while adding reservation.");
    }
}

export async function checkInGear(gearIds: string[]): Promise<boolean> {
    try {
        const response = await axios.put(
            `${baseURL}/api/v1/gear/checkIn`,
            {
                ids: gearIds
            },
            authConfig()
        );

        if (response.data && response.data.data) {
            return response.data.data;
        } else {
            throw new Error("Server error while checking in gear");
        }
    } catch (error: any) {
        handleApiErrors("gear", error);
        throw new Error("An unexpected error occurred while checking in gear");
    }
}

export const verifyAccessToken = async (accessToken: string): Promise<IdentityProps> => {
    try {
        const response = await axios.post(`${baseURL}/api/v1/auth/google`, {
            access_token: accessToken
        });

        const jwtToken = response.data.data;

        if (!isValidJwtFormat(jwtToken)) {
            throw new Error("No valid token returned from server. Please try logging in again.");
        }

        const decodedJWT: any = parseJwt(jwtToken);

        if (isIdentityProps(decodedJWT)) {
            if ((decodedJWT as IdentityProps).role === "user") {
                throw new Error("Invalid Permissions");
            }

            setStoredToken(jwtToken);

            return decodedJWT;
        } else {
            throw new Error("Invalid Token Response");
        }
    } catch (error: any) {
        handleApiErrors("authentication", error);
        throw new Error("Unexpected error occured while verifying access token");
    }
};

export const uploadFileToS3 = async (uploadedFile: File): Promise<string> => {
    const formData = new FormData();
    formData.append("profilePic", uploadedFile);

    try {
        const response = await axios.post(`${baseURL}/api/v1/upload`, formData, authConfig());
        if (response.data && response.data.data) {
            return response.data.data;
        } else {
            throw new Error("Server error while uploading file.");
        }
    } catch (error: any) {
        handleApiErrors("file_upload", error);
        throw new Error("Failed to upload image to server");
    }
};

/**
 * Verifies (and refreshes) the stored session. Throws SessionExpiredError on 401 / bad token;
 * any other failure (5xx, network) throws a regular Error so the caller can surface it.
 */
export async function verifyJWTToken(jwt: string): Promise<IdentityProps> {
    let response;
    try {
        response = await axios.post(`${baseURL}/api/v1/auth/verify`, {
            jwtToken: jwt // Send token to backend for verification
        });
    } catch (error: any) {
        if (error instanceof SessionExpiredError) throw error;
        if (error.response) {
            throw new Error(
                `Couldn't verify your session (server error ${error.response.status}). Please try again shortly.`
            );
        }
        throw new Error("Couldn't reach the server to verify your session. Check your connection.");
    }

    const jwtToken = response.data?.data;
    if (!isValidJwtFormat(jwtToken)) {
        expireSession();
        throw new SessionExpiredError();
    }

    const decodedJWT: any = parseJwt(jwtToken);
    if (!isIdentityProps(decodedJWT) || decodedJWT.role === "user") {
        expireSession();
        throw new SessionExpiredError("Invalid permissions. Please log in with a staff account.");
    }

    setStoredToken(jwtToken);
    return decodedJWT;
}

export async function getStaff(): Promise<StaffProps[]> {
    try {
        const response = await axios.get(`${baseURL}/api/v1/staff`, authConfig());

        if (response.data && response.data.data) {
            return response.data.data;
        } else {
            throw new Error("No staff data received from the server.");
        }
    } catch (error: any) {
        handleApiErrors("staff", error);
        throw new Error("An unexpected error occurred in getStaff."); // never gets triggered, here for type safety
    }
}

export async function getStaffProfiles(): Promise<StaffProfile[]> {
    try {
        const response = await axios.get(`${baseURL}/api/v1/staff_protected`);

        if (response.data && response.data.data) {
            return response.data.data;
        } else {
            throw new Error("No staff profile data received from the server.");
        }
    } catch (error: any) {
        handleApiErrors("staff_profiles", error);
        throw new Error("An unexpected error occurred in getting staff profiles."); // never gets triggered, here for type safety
    }
}

export async function getStaffById(staffId: string): Promise<StaffProps> {
    try {
        const response = await axios.get(`${baseURL}/api/v1/staff/${staffId}`, authConfig());

        if (response.data && response.data.data) {
            return response.data.data as StaffProps;
        } else {
            throw new Error("Error while fetching staff data.");
        }
    } catch (error: any) {
        console.error("Error fetching staff by ID:", error);
        throw error;
    }
}

export async function updateStaff(updatedStaff: StaffProps): Promise<StaffProps> {
    const copiedStaff = {...updatedStaff};
    delete copiedStaff.memberDetails; // Assuming this is an unwanted property in the request

    const url = `${baseURL}/api/v1/staff/${copiedStaff._id}`;

    try {
        const response = await axios.patch(url, copiedStaff, authConfig());

        if (response.data && response.data.data) {
            return response.data.data;
        } else {
            throw new Error();
        }
    } catch (error: any) {
        // Rethrow the error with a meaningful message, possibly including server-provided error information
        throw new Error(error.response?.data?.error || "Failed to update staff.");
    }
}

export async function deleteStaff(ids: string[]): Promise<number> {
    try {
        const response = await axios.delete(`${baseURL}/api/v1/staff/bulk-delete`, {
            data: {ids},
            ...authConfig()
        });

        if (response.data && response.data.data) {
            const deletedCount: number = response.data.data;
            return deletedCount;
        } else {
            throw new Error("No staff data received from the server.");
        }
    } catch (error: any) {
        handleApiErrors("staff", error);
        throw new Error("An unexpected error occurred in deleteStaff.");
    }
}

export async function addStaff(newStaffProps: NewStaffProps): Promise<StaffProps> {
    try {
        const response = await axios.post(`${baseURL}/api/v1/staff`, newStaffProps, authConfig());

        if (response.data && response.data.data) {
            return response.data.data;
        } else {
            throw new Error("Staff data not received from the server.");
        }
    } catch (error: any) {
        handleApiErrors("staff", error);
        throw new Error("An unexpected error occurred while adding staff.");
    }
}

export async function getTrips(): Promise<TripProps[]> {
    try {
        const response = await axios.get(`${baseURL}/api/v1/trips`, authConfig());

        if (response.data && response.data.data) {
            return (response.data.data as TripProps[]).map(normalizeTrip);
        }

        throw new Error("No trips data received from the server.");
    } catch (error: any) {
        handleApiErrors("trip", error);
        throw new Error("An unexpected error occurred in getTrips.");
    }
}

export async function getTripById(tripId: string): Promise<TripProps> {
    try {
        const response = await axios.get(`${baseURL}/api/v1/trips/${tripId}`, authConfig());

        if (response.data && response.data.data) {
            return normalizeTrip(response.data.data as TripProps);
        }

        throw new Error("No trip data received from the server.");
    } catch (error: any) {
        handleApiErrors("trip", error);
        throw new Error("An unexpected error occurred in getTripById.");
    }
}

export async function addTrip(newTripData: NewTripProps): Promise<TripProps> {
    try {
        const response = await axios.post(`${baseURL}/api/v1/trips`, newTripData, authConfig());

        if (response.data && response.data.data) {
            return normalizeTrip(response.data.data as TripProps);
        }

        throw new Error("Trip data not received from the server.");
    } catch (error: any) {
        handleApiErrors("trip", error);
        throw new Error("An unexpected error occurred while adding a trip.");
    }
}

export async function updateTrip(tripId: string, updates: UpdateTripProps): Promise<TripProps> {
    try {
        const response = await axios.patch(
            `${baseURL}/api/v1/trips/${tripId}`,
            updates,
            authConfig()
        );

        if (response.data && response.data.data) {
            return normalizeTrip(response.data.data as TripProps);
        }

        throw new Error("Trip data not received from the server.");
    } catch (error: any) {
        handleApiErrors("trip", error);
        throw new Error("An unexpected error occurred while updating a trip.");
    }
}

export async function deleteTrip(tripId: string): Promise<boolean> {
    try {
        const response = await axios.delete(`${baseURL}/api/v1/trips/${tripId}`, authConfig());

        if (response.data && response.data.data !== undefined) {
            return !!response.data.data;
        }

        return true;
    } catch (error: any) {
        handleApiErrors("trip", error);
        throw new Error("An unexpected error occurred while deleting a trip.");
    }
}

export async function addTripComment(
    tripId: string,
    newComment: NewTripComment
): Promise<TripComment> {
    try {
        const response = await axios.post(
            `${baseURL}/api/v1/trips/${tripId}/comments`,
            newComment,
            authConfig()
        );

        if (response.data && response.data.data) {
            return normalizeTripComment(response.data.data as TripComment);
        }

        throw new Error("Trip comment data not received from the server.");
    } catch (error: any) {
        handleApiErrors("trip comment", error);
        throw new Error("An unexpected error occurred while adding a trip comment.");
    }
}
const getFilenameFromContentDisposition = (header: string | undefined): string | null => {
    if (!header) return null;
    const utf8Match = header.match(/filename\*=UTF-8''([^;]+)/i);
    if (utf8Match) return decodeURIComponent(utf8Match[1].trim());
    const match = header.match(/filename="?([^";]+)"?/i);
    return match ? match[1].trim() : null;
};

export async function downloadTripContacts(tripId: string): Promise<void> {
    try {
        const response = await axios.get(`${baseURL}/api/v1/trips/${tripId}/export`, {
            ...authConfig(),
            responseType: "blob"
        });

        const blob = response.data as Blob;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download =
            getFilenameFromContentDisposition(response.headers["content-disposition"]) ||
            "trip-contacts.csv";
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    } catch (error: any) {
        handleApiErrors("trip contact", error);
        throw new Error("Failed to export trip contacts.");
    }
}

interface FeedbackProps {
    name: string;
    email: string;
    phone: string;
    subject: string;
    feedback: string;
}

export async function sendFeedback(feedbackData: FeedbackProps): Promise<void> {
    console.log(feedbackData);
    try {
        await axios.post(`${baseURL}/api/v1/mail/send-feedback`, feedbackData);
    } catch (error: any) {
        throw new Error("Server error while sending feedback.");
    }
}

async function sendWelcomeEmail(email: string, name: string): Promise<void> {
    try {
        // Customize this part to send a welcome email to the provided email address
        // You can use axios.post or any other method suitable for your API
        console.log(`Sending welcome email to ${email}...`);
        await axios.post(`${baseURL}/api/v1/mail/send-welcome-email`, {email, name});
        console.log(`Welcome email sent successfully to ${email}!`);
    } catch (error: any) {
        console.error(`Error sending welcome email to ${email}:`, error);
    }
}

const settingsError = (error: any, fallback: string): Error => {
    if (error instanceof SessionExpiredError) return error;
    if (error.response?.status === 403) {
        return new Error("Only board members can edit the welcome email.");
    }
    return new Error(error.response?.data?.error || fallback);
};

export async function getWelcomeEmailSettings(): Promise<WelcomeEmailSettings> {
    try {
        const response = await axios.get(`${baseURL}/api/v1/settings/welcome-email`, authConfig());
        return response.data.data as WelcomeEmailSettings;
    } catch (error: any) {
        throw settingsError(error, "Failed to load the welcome email.");
    }
}

export async function saveWelcomeEmailSettings(
    template: EmailTemplate
): Promise<WelcomeEmailSettings> {
    try {
        const response = await axios.put(
            `${baseURL}/api/v1/settings/welcome-email`,
            template,
            authConfig()
        );
        return response.data.data as WelcomeEmailSettings;
    } catch (error: any) {
        throw settingsError(error, "Failed to save the welcome email.");
    }
}

export async function resetWelcomeEmailSettings(): Promise<WelcomeEmailSettings> {
    try {
        const response = await axios.delete(
            `${baseURL}/api/v1/settings/welcome-email`,
            authConfig()
        );
        return response.data.data as WelcomeEmailSettings;
    } catch (error: any) {
        throw settingsError(error, "Failed to reset the welcome email.");
    }
}

/** Sends the given (possibly unsaved) template to the logged-in admin; returns the recipient. */
export async function sendTestWelcomeEmail(template: EmailTemplate): Promise<string> {
    try {
        const response = await axios.post(
            `${baseURL}/api/v1/settings/welcome-email/test`,
            template,
            authConfig()
        );
        return response.data.data.sent_to as string;
    } catch (error: any) {
        throw settingsError(error, "Failed to send the test email.");
    }
}

export async function getLinkResources(): Promise<LinkGroupType[]> {
    try {
        const response = await axios.get(`${baseURL}/api/v1/resources/links`, authConfig());
        if (response.data && response.data.data) {
            return response.data.data as LinkGroupType[];
        } else {
            throw new Error("No resource data received from the server.");
        }
    } catch (error: any) {
        // Implement your error handling logic (e.g., handleApiErrors)
        console.error("Error fetching resources:", error);
        throw new Error("An unexpected error occurred while fetching resources.");
    }
}
