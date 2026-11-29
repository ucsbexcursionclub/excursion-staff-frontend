import {GridRowSelectionModel} from "@mui/x-data-grid";
import React, {createContext, useContext, useEffect, useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {
    addGear,
    checkInGear,
    deleteGearItems,
    getGear,
    markReservationsContacted,
    sendOverdueGearEmails,
    updateGear
} from "../utils/api";
import {GearProps, MemberProps, NewGearProps, NotificationProps} from "../utils/types";
import {useReservations} from "./ReservationProvider";
import {useLogin} from "./LoginProvider";
import {useSnackbar} from "./SnackBarProvider";

interface GearContextProps {
    gearData: GearProps[];
    setGearData: React.Dispatch<React.SetStateAction<GearProps[]>>;
    handleGearUpdate: (modifiedGear: GearProps) => Promise<GearProps | null>;
    retrieveGearItem: (id: string) => GearProps | undefined;
    retrieveGearItemByRFID: (rfid: string) => GearProps | undefined;
    handleGearDelete: (selectedGear: GearProps[]) => Promise<void>;
    handleGearCheckout: (selectedMember: MemberProps, selectedGear: GearProps[]) => Promise<void>;
    handleGearCheckin: (selectedGear: GearProps[]) => Promise<void>;
    handleGearMarkContacted: (selectedGear: GearProps[]) => Promise<void>;
    handleSendOverdueEmails: (selectedGear: GearProps[]) => Promise<void>;
    handleGearAdd: (newGearData: NewGearProps) => Promise<void>;
    refetchGears: (ids: string[]) => Promise<void>;
    setGearRowSelectionModel: React.Dispatch<React.SetStateAction<GridRowSelectionModel>>;
    gearRowSelectionModel: GridRowSelectionModel;
    validateRowSelection: () => boolean;
}

const useGearState = () => {
    const queryClient = useQueryClient();
    const [gearData, setGearData] = useState<GearProps[]>([]);
    const {isStaff} = useLogin();

    const {data: fetchGearData} = useQuery({
        queryKey: ["gear"],
        queryFn: getGear,
        enabled: isStaff
    });

    useEffect(() => {
        if (fetchGearData) {
            setGearData(fetchGearData);
            fetchGearData.forEach(async (gearItem) => {
                queryClient.setQueryData(["gearItem", gearItem._id], gearItem);
                await queryClient.prefetchQuery({
                    queryKey: ["gearItem", gearItem._id],
                    initialData: gearItem,
                    staleTime: Infinity
                });
            });
        }
    }, [fetchGearData, queryClient]);

    return {gearData, setGearData};
};

const useGearOperations = (
    gearData: GearProps[],
    setGearData: React.Dispatch<React.SetStateAction<GearProps[]>>,
    gearRowSelectionModel: GridRowSelectionModel,
    setGearRowSelectionModel: React.Dispatch<React.SetStateAction<GridRowSelectionModel>>
) => {
    const queryClient = useQueryClient();

    const {handleReservationAdd, refetchReservations} = useReservations();
    const {addNotification} = useSnackbar();

    const syncGearList = (updater: (currentGear: GearProps[]) => GearProps[]) => {
        const currentGear = queryClient.getQueryData<GearProps[]>(["gear"]) || gearData;
        const nextGear = updater(currentGear);
        queryClient.setQueryData(["gear"], nextGear);
        setGearData(nextGear);
    };

    const refreshGearList = async () => {
        await queryClient.refetchQueries(
            {queryKey: ["gear"], exact: true},
            {throwOnError: true}
        );
        const refreshedGear = queryClient.getQueryData<GearProps[]>(["gear"]) || [];
        setGearData(refreshedGear);
    };

    const handleGearUpdate = async (modifiedGear: GearProps): Promise<GearProps | null> => {
        try {
            const updatedGear = await updateGear(modifiedGear);

            queryClient.setQueryData(["gearItem", updatedGear._id], updatedGear);
            syncGearList((currentGear) => {
                const hasExistingGear = currentGear.some((gear) => gear._id === updatedGear._id);
                if (!hasExistingGear) return [...currentGear, updatedGear];
                return currentGear.map((gear) =>
                    gear._id === updatedGear._id ? updatedGear : gear
                );
            });
            addNotification({message: "Successfully updated gear!", type: "success"});
            return updatedGear;
        } catch (error: any) {
            addNotification({message: error.message, type: "error"});
            return null;
        }
    };

    const retrieveGearItem = (id: string) => {
        return gearData.filter((gear) => gear._id === id)[0];
    };

    const retrieveGearItemByRFID = (rfid: string) => {
        return gearData.filter((gear) => gear.rfid === rfid)[0];
    };

    const handleGearDelete = async (selectedGear: GearProps[]) => {
        const gearIds = selectedGear.map((gear) => gear._id);

        try {
            const deletedCount = await deleteGearItems(gearIds);

            if (deletedCount !== gearIds.length) {
                throw new Error("Some gear items could not be deleted.");
            }

            gearIds.map((id) => {
                queryClient.removeQueries({queryKey: ["gearItem", id], exact: true});
            });

            syncGearList((currentGear) =>
                currentGear.filter((gear) => !gearIds.includes(gear._id))
            );
            addNotification({
                message: `${deletedCount} gear items successfully deleted.`,
                type: "success"
            });
            setGearRowSelectionModel([]);
        } catch (error: any) {
            addNotification({
                message: error.message || "Error deleting gear items. Try again later.",
                type: "error"
            });
        }
    };

    const handleGearAdd = async (newGearData: NewGearProps) => {
        try {
            const addedGear = await addGear(newGearData);

            queryClient.setQueryData(["gearItem", addedGear._id], addedGear);
            await queryClient.prefetchQuery({
                queryKey: ["gearItem", addedGear._id],
                initialData: addedGear,
                staleTime: Infinity
            });

            syncGearList((currentGear) => [...currentGear, addedGear]);
            addNotification({message: "Gear successfully added!", type: "success"});
        } catch (error: any) {
            addNotification({
                message: error.message || "Error adding gear. Try again later.",
                type: "error"
            });
        }
    };

    const handleGearCheckout = async (selectedMember: MemberProps, selectedGear: GearProps[]) => {
        setGearRowSelectionModel([]);

        await handleReservationAdd(selectedMember, selectedGear);
        await refetchGears(selectedGear.map((gear) => gear._id));
    };

    const handleGearCheckin = async (selectedGear: GearProps[]) => {
        try {
            setGearRowSelectionModel([]);

            await checkInGear(selectedGear.map((gear) => gear._id));
            await refetchGears(selectedGear.map((gear) => gear._id));

            const reservationIds = selectedGear
                .map((gear) => gear.current_reservation)
                .filter(Boolean) as string[];

            await refetchReservations(reservationIds);
        } catch (error: any) {
            addNotification({
                message: error.message || "Error checking in gear. Try again later.",
                type: "error"
            });
        }
    };

    // Sets "last contacted" to today on the current reservation of every selected, checked out gear
    const handleGearMarkContacted = async (selectedGear: GearProps[]) => {
        const checkedOutGear = selectedGear.filter((gear) => gear.current_reservation);
        const reservationIds = Array.from(
            new Set(checkedOutGear.map((gear) => gear.current_reservation as string))
        );

        if (reservationIds.length === 0) {
            addNotification({message: "None of the selected gear is checked out.", type: "error"});
            return;
        }

        try {
            await markReservationsContacted(reservationIds);

            await refetchReservations(reservationIds);
            await refetchGears(checkedOutGear.map((gear) => gear._id));

            setGearRowSelectionModel([]);
            addNotification({
                message: `Marked ${reservationIds.length} ${
                    reservationIds.length === 1 ? "reservation" : "reservations"
                } as contacted today.`,
                type: "success"
            });
        } catch (error: any) {
            addNotification({
                message: error.message || "Error updating last contacted. Try again later.",
                type: "error"
            });
        }
    };

    // Sends one overdue notice per member; the server re-checks what is overdue
    const handleSendOverdueEmails = async (selectedGear: GearProps[]) => {
        try {
            const result = await sendOverdueGearEmails(selectedGear.map((gear) => gear._id));
            const plural = (count: number) => (count === 1 ? "email" : "emails");

            // Last contacted changed on every reservation that was emailed, so reload the list
            await refreshGearList();
            setGearRowSelectionModel([]);

            if (result.failed.length > 0) {
                addNotification({
                    message: `Sent ${result.sent.length} ${plural(result.sent.length)}. Failed for: ${result.failed
                        .map((f) => `${f.name || f.email} (${f.error})`)
                        .join(", ")}`,
                    type: "error"
                });
            } else if (result.sent.length === 0) {
                addNotification({message: "None of the selected gear is overdue.", type: "error"});
            } else {
                addNotification({
                    message: `Sent ${result.sent.length} overdue ${plural(result.sent.length)}.`,
                    type: "success"
                });
            }
        } catch (error: any) {
            addNotification({
                message: error.message || "Error sending overdue emails. Try again later.",
                type: "error"
            });
        }
    };

    const refetchGears = async (ids: string[]) => {
        await Promise.all(
            ids.map((id) => {
                return queryClient.refetchQueries(
                    {queryKey: ["gearItem", id], exact: true},
                    {throwOnError: true}
                );
            })
        );
        await refreshGearList();
    };

    const validateRowSelection = () => {
        if (gearRowSelectionModel.length === 0) {
            const newNotification: NotificationProps = {
                message: "Select at least one row of gear.",
                type: "error"
            };
            addNotification(newNotification);
            return false;
        } else {
            return true;
        }
    };

    return {
        handleGearUpdate,
        retrieveGearItem,
        refetchGears,
        retrieveGearItemByRFID,
        handleGearDelete,
        handleGearAdd,
        handleGearCheckout,
        handleGearCheckin,
        handleGearMarkContacted,
        handleSendOverdueEmails,
        validateRowSelection
    };
};

const GearContext = createContext<GearContextProps | undefined>(undefined);

interface DataProviderProps {
    children: React.ReactNode;
}

export const GearProvider: React.FC<DataProviderProps> = ({children}) => {
    const {gearData, setGearData} = useGearState();
    const [gearRowSelectionModel, setGearRowSelectionModel] = useState<GridRowSelectionModel>([]);
    const gearOps = useGearOperations(
        gearData,
        setGearData,
        gearRowSelectionModel,
        setGearRowSelectionModel
    );

    return (
        <GearContext.Provider
            value={{
                gearData,
                setGearData,
                gearRowSelectionModel,
                setGearRowSelectionModel,
                ...gearOps
            }}
        >
            {children}
        </GearContext.Provider>
    );
};

export const useGear = (): GearContextProps => {
    const context = useContext(GearContext);
    if (!context) {
        throw new Error("useGear must be used within a GearProvider");
    }
    return context;
};
