package com.telaccount.accounting.transport;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.util.*;

/**
 * The choices behind the drop-down boxes of Fleet, Logistics and Rentals. Each company has its own copy of every list, which it can add to, rename and switch off
 * (see {@link TransportListController}). The first time a list is used, the usual choices are put in it. A choice is stored on a record by its code, so renaming
 * it later changes how it reads everywhere and keeps old records valid.
 */
@Service
public class TransportLists {
    /** One list: which module it belongs to, what it is called on screen and its first choices as code, name. */
    public record Def(String key, String group, String label, String[][] defaults) {
    }

    private static String[][] pairs(String... names) {
        String[][] out = new String[names.length][];
        for (int i = 0; i < names.length; i++) {
            String[] p = names[i].split("=", 2);
            out[i] = new String[]{p[0], p[1]};
        }
        return out;
    }

    public static final List<Def> LISTS = List.of(
            new Def("VEHICLE_TYPE", "FLEET", "Vehicle types", pairs("TRUCK=Truck", "VAN=Van", "CAR=Car", "BUS=Bus", "BIKE=Motorbike", "TRAILER=Trailer", "FORKLIFT=Forklift", "TRACTOR=Tractor", "OTHER=Other")),
            new Def("FUEL_TYPE", "FLEET", "Fuel types", pairs("DIESEL=Diesel", "PETROL=Petrol", "ELECTRIC=Electric", "HYBRID=Hybrid", "LPG=LPG", "NONE=None (trailer)")),
            new Def("OWNERSHIP", "FLEET", "Ownership", pairs("OWNED=Owned", "LEASED=Leased", "HIRED=Hired in", "OWNER_OPERATOR=Owner-operator")),
            new Def("SERVICE_KIND", "FLEET", "Kinds of service and repair", pairs("SERVICE=Routine service", "REPAIR=Repair", "TYRES=Tyres", "BATTERY=Battery", "BRAKES=Brakes", "INSPECTION=Inspection",
                    "BODYWORK=Bodywork", "OTHER=Other")),
            new Def("DOCUMENT_KIND", "FLEET", "Kinds of paper (insurance, licences)", pairs("INSURANCE=Insurance", "LICENCE=Vehicle licence", "ROADWORTHY=Roadworthy certificate", "PERMIT=Permit",
                    "TAX=Road tax", "OPERATOR=Operator licence", "CROSS_BORDER=Cross-border permit", "OTHER=Other")),
            new Def("INCIDENT_KIND", "FLEET", "Kinds of incident", pairs("ACCIDENT=Accident", "BREAKDOWN=Breakdown", "THEFT=Theft", "FINE=Fine", "DAMAGE=Damage", "OTHER=Other")),
            new Def("LICENCE_CLASS", "FLEET", "Driving licence classes", pairs("CLASS1=Class 1", "CLASS2=Class 2", "CLASS3=Class 3", "CLASS4=Class 4", "CLASS5=Class 5")),
            new Def("TYRE_POSITION", "FLEET", "Tyre positions", pairs("FL=Front left", "FR=Front right", "RL=Rear left", "RR=Rear right", "SPARE=Spare", "D1=Drive axle 1", "D2=Drive axle 2", "T1=Trailer axle 1", "T2=Trailer axle 2")),
            new Def("INSPECTION_ITEM", "FLEET", "Pre-trip inspection checks", pairs("TYRES=Tyres and wheel nuts", "LIGHTS=Lights and indicators", "BRAKES=Brakes", "OIL=Oil and coolant levels", "FUEL=Fuel level",
                    "MIRRORS=Mirrors and windscreen", "HORN=Horn and wipers", "FIRE=Fire extinguisher and triangles", "LOAD=Load secured", "DOCS=Papers in the cab")),
            new Def("CARGO_TYPE", "LOGISTICS", "Cargo types", pairs("GENERAL=General goods", "PERISHABLE=Perishable (cold chain)", "FRAGILE=Fragile", "HAZARDOUS=Hazardous", "BULK=Bulk", "LIQUID=Liquid",
                    "LIVESTOCK=Livestock", "MACHINERY=Machinery and heavy loads", "PARCELS=Parcels and documents")),
            new Def("SERVICE_LEVEL", "LOGISTICS", "Service levels", pairs("STANDARD=Standard", "EXPRESS=Express", "SAME_DAY=Same day", "ECONOMY=Economy")),
            new Def("PACKAGE_TYPE", "LOGISTICS", "Package types", pairs("PALLET=Pallet", "CARTON=Carton", "BAG=Bag", "DRUM=Drum", "CRATE=Crate", "CONTAINER20=Container 20 ft", "CONTAINER40=Container 40 ft", "LOOSE=Loose")),
            new Def("CHARGE_TYPE", "LOGISTICS", "Extra charges on a job", pairs("FUEL_SURCHARGE=Fuel surcharge", "WAITING=Waiting time", "BORDER=Border and customs fees", "LOADING=Loading and offloading",
                    "INSURANCE=Cargo insurance", "TOLL=Tolls", "STORAGE=Storage", "OTHER=Other")),
            new Def("EXPENSE_TYPE", "LOGISTICS", "Trip expenses", pairs("FUEL=Fuel on the road", "TOLL=Tolls", "BORDER=Border fees", "ALLOWANCE=Driver allowance", "PARKING=Parking and escort", "LOADING=Loading labour",
                    "ROAD_REPAIR=Repairs on the road", "ACCOMMODATION=Accommodation", "OTHER=Other")),
            new Def("FAILURE_REASON", "LOGISTICS", "Reasons a delivery fails", pairs("ABSENT=Customer not there", "ADDRESS=Wrong or unknown address", "REFUSED=Goods refused", "BREAKDOWN=Vehicle breakdown",
                    "ROAD=Road closed or impassable", "WEATHER=Weather", "DOCUMENTS=Documents missing", "OTHER=Other")),
            new Def("CLAIM_KIND", "LOGISTICS", "Kinds of claim", pairs("DAMAGE=Damaged goods", "LOSS=Lost or short goods", "DELAY=Late delivery", "OTHER=Other")),
            new Def("BORDER_POST", "LOGISTICS", "Border posts", pairs("BEITBRIDGE=Beitbridge", "PLUMTREE=Plumtree", "CHIRUNDU=Chirundu", "KAZUNGULA=Kazungula", "FORBES=Forbes", "NYAMAPANDA=Nyamapanda", "VICTORIA_FALLS=Victoria Falls")),
            new Def("CON_PROJECT_TYPE", "BUILDING", "Project types", pairs("HOUSE=House", "COMMERCIAL=Commercial building", "INDUSTRIAL=Industrial", "ROAD=Roads and paving", "CIVIL=Civil works", "RENOVATION=Renovation", "BOREHOLE=Borehole and water", "ELECTRICAL=Electrical", "PLUMBING=Plumbing", "OTHER=Other")),
            new Def("CON_TRADE", "BUILDING", "Trades", pairs("BUILDER=Builder", "CARPENTER=Carpenter", "PLUMBER=Plumber", "ELECTRICIAN=Electrician", "PAINTER=Painter", "STEEL=Steel fixer", "OPERATOR=Plant operator", "GENERAL=General hand", "FOREMAN=Foreman")),
            new Def("AGR_CROP", "FARMING", "Crops", pairs("MAIZE=Maize", "TOBACCO=Tobacco (Virginia)", "SOYA=Soya beans", "WHEAT=Wheat", "SORGHUM=Sorghum", "GROUNDNUTS=Groundnuts", "COTTON=Cotton", "SUGAR_BEANS=Sugar beans",
                    "TOMATOES=Tomatoes", "POTATOES=Potatoes", "VEGETABLES=Vegetables", "HORTICULTURE=Horticulture and flowers", "PASTURE=Pasture and fodder", "OTHER=Other")),
            new Def("AGR_ACTIVITY", "FARMING", "Farm activities", pairs("LAND_PREP=Land preparation", "PLANTING=Planting", "BASAL=Basal fertiliser", "TOP_DRESSING=Top dressing", "SPRAYING=Spraying", "WEEDING=Weeding", "IRRIGATION=Irrigation",
                    "SCOUTING=Scouting for pests", "REAPING=Reaping and curing", "HARVESTING=Harvesting", "GRADING=Grading and baling", "TRANSPORT=Transport", "OTHER=Other")),
            new Def("AGR_GRADE", "FARMING", "Produce grades", pairs("A=Grade A", "B=Grade B", "C=Grade C", "REJECT=Reject")),
            new Def("AGR_UNIT", "FARMING", "Units of produce", pairs("KG=kg", "TONNE=tonne", "BAG50=50 kg bag", "BALE=bale", "CRATE=crate", "LITRE=litre", "HEAD=head")),
            new Def("AGR_TENURE", "FARMING", "Land tenure", pairs("OWN=Own title", "LEASE=Leased", "LEASE99=99-year lease", "OFFER=Offer letter or permit", "COMMUNAL=Communal", "CONTRACT=Contract land")),
            new Def("AGR_SPECIES", "FARMING", "Kinds of livestock", pairs("CATTLE=Cattle", "GOATS=Goats", "SHEEP=Sheep", "PIGS=Pigs", "BROILERS=Broilers", "LAYERS=Layers", "RABBITS=Rabbits", "FISH=Fish")),
            new Def("AGR_ANIMAL_EVENT", "FARMING", "Livestock events", pairs("WEIGHT=Weighed", "VACCINATION=Vaccinated", "TREATMENT=Treated", "DIPPING=Dipped or dosed", "FEED=Feed given", "BIRTH=Birth", "DEATH=Death", "SERVICE=Served (breeding)",
                    "PREGNANCY=Pregnancy check", "MOVED=Moved", "EGGS=Eggs collected", "MILK=Milk collected (litres)")),
            new Def("CAR_CATEGORY", "CARHIRE", "Car categories", pairs("ECONOMY=Economy", "SEDAN=Sedan", "SUV=SUV", "PICKUP=Pick-up", "MINIBUS=Minibus", "LUXURY=Luxury")),
            new Def("CAR_FINE_KIND", "CARHIRE", "Fines and charges after a hire", pairs("SPEEDING=Speeding fine", "PARKING=Parking fine", "TOLL=Toll fees", "TRAFFIC=Other traffic offence", "TOWING=Towing and impound", "CLEANING=Extra cleaning", "OTHER=Other")),
            new Def("CAR_EXTRA", "CARHIRE", "Hire extras", pairs("DRIVER=Driver", "ADDITIONAL_DRIVER=Additional driver", "CHILD_SEAT=Child seat", "GPS=GPS", "WAIVER=Damage waiver", "CROSS_BORDER=Cross-border papers", "DELIVERY=Delivery and collection")),
            new Def("POLICY_CLASS", "INSURANCE", "Classes of insurance", pairs("MOTOR=Motor", "HOUSEHOLD=Household", "COMMERCIAL=Commercial property", "FUNERAL=Funeral", "LIFE=Life", "MEDICAL=Medical", "MARINE=Goods in transit and marine", "LIABILITY=Liability", "AGRICULTURE=Agriculture", "OTHER=Other")),
            new Def("DOC_TYPE", "DMS", "Document types", pairs("CONTRACT=Contract", "POLICY=Policy", "LETTER=Letter", "INVOICE=Invoice", "REPORT=Report", "MINUTES=Minutes", "HR=HR record",
                    "FORM=Form", "CERTIFICATE=Certificate or licence", "DRAWING=Drawing", "OTHER=Other")),
            new Def("METER_KIND", "RENTAL", "Kinds of meter", pairs("WATER=Water", "ELECTRICITY=Electricity", "GAS=Gas", "OTHER=Other")),
            new Def("GRADE", "SCHOOL", "Grades and forms", pairs("ECD_A=ECD A", "ECD_B=ECD B", "GRADE1=Grade 1", "GRADE2=Grade 2", "GRADE3=Grade 3", "GRADE4=Grade 4", "GRADE5=Grade 5", "GRADE6=Grade 6", "GRADE7=Grade 7",
                    "FORM1=Form 1", "FORM2=Form 2", "FORM3=Form 3", "FORM4=Form 4", "FORM5=Form 5 (Lower sixth)", "FORM6=Form 6 (Upper sixth)")),
            new Def("FEE_TYPE", "SCHOOL", "Kinds of fee", pairs("TUITION=Tuition", "BOARDING=Boarding", "LEVY=Development levy", "SPORTS=Sports and clubs", "EXAM=Examination fees", "TRANSPORT=School transport", "UNIFORM=Uniform and books", "OTHER=Other")),
            new Def("BOARDING", "SCHOOL", "Day, boarding and flexi", pairs("DAY=Day scholar", "BOARDER=Boarder", "FLEXI=Flexi boarder")),
            new Def("CONCESSION_KIND", "SCHOOL", "Kinds of discount and bursary", pairs("SIBLING=Sibling discount", "STAFF=Staff child", "BURSARY=Bursary", "SCHOLARSHIP=Scholarship", "ORPHAN=Orphan or vulnerable child", "OTHER=Other")),
            new Def("EXIT_REASON", "SCHOOL", "Reasons for leaving", pairs("TRANSFER=Transferred to another school", "COMPLETED=Completed school", "FEES=Left because of fees", "RELOCATED=Family relocated", "EXPELLED=Expelled", "OTHER=Other")),
            new Def("EXAM_BOARD", "SCHOOL", "Examining boards", pairs("ZIMSEC=ZIMSEC", "CAMBRIDGE=Cambridge", "PEARSON=Pearson Edexcel", "OTHER=Other")),
            new Def("EXAM_LEVEL", "SCHOOL", "Examination levels", pairs("GRADE7=Grade 7", "OLEVEL=Ordinary Level (O-Level)", "ALEVEL=Advanced Level (A-Level)", "IGCSE=IGCSE", "OTHER=Other")),
            new Def("SUBJECT", "SCHOOL", "Examination subjects", pairs("ENGLISH=English Language", "MATHEMATICS=Mathematics", "SHONA=Shona", "NDEBELE=Ndebele", "GENERAL_PAPER=General Paper", "CONTENT=Content subjects", "PRACTICAL=Practical subjects",
                    "INTEGRATED_SCIENCE=Integrated Science", "COMBINED_SCIENCE=Combined Science", "PHYSICS=Physics", "CHEMISTRY=Chemistry", "BIOLOGY=Biology", "HISTORY=History", "GEOGRAPHY=Geography", "COMMERCE=Commerce",
                    "ACCOUNTS=Principles of Accounts", "BUSINESS=Business Enterprise Skills", "COMPUTER=Computer Science", "AGRICULTURE=Agriculture", "FOOD=Food Technology", "RELIGIOUS=Family and Religious Studies",
                    "LITERATURE=Literature in English", "ART=Art", "MUSIC=Music", "PE=Physical Education", "TECH_GRAPHICS=Technical Graphics", "WOODWORK=Woodwork", "FRENCH=French", "ECONOMICS=Economics", "PURE_MATHS=Pure Mathematics")),
            new Def("TRIP_KIND", "SCHOOL", "Kinds of trip", pairs("EDUCATIONAL=Educational tour", "SPORTS=Sports tournament", "CULTURAL=Cultural or arts event", "RELIGIOUS=Church or camp", "FIELD=Field trip", "OTHER=Other")),
            new Def("UNIT_TYPE", "RENTAL", "Kinds of unit", pairs("FLAT=Flat", "HOUSE=House", "ROOM=Room", "SHOP=Shop", "OFFICE=Office", "WAREHOUSE=Warehouse", "STAND=Stand", "OTHER=Other")));

    private static final Map<String, Def> BY_KEY = new LinkedHashMap<>();

    static {
        LISTS.forEach(d -> BY_KEY.put(d.key(), d));
    }

    private final JdbcClient jdbc;

    TransportLists(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public static Def def(String key) {
        Def d = BY_KEY.get(key);
        if (d == null) {
            throw new IllegalArgumentException("Unknown list " + key);
        }
        return d;
    }

    /** The active choices of a list, as id (the code) and name, in the company's order. Call it before other reads in a request: it may add the first choices. */
    public List<Map<String, Object>> options(String key) {
        seed(key);
        RequestContext c = RequestContext.get();
        return jdbc.sql("select code id, name from transport_list where company_id = ? and tenant_id = ? and list_key = ? and active order by sort_order, name")
                .params(c.companyId(), c.tenantId(), key).query().listOfRows();
    }

    /** Refuses a value that is not an active choice of the list. An empty value is left to the caller. */
    public void require(String key, String code) {
        if (code == null || code.isBlank()) {
            return;
        }
        seed(key);
        RequestContext c = RequestContext.get();
        long n = jdbc.sql("select count(*) from transport_list where company_id = ? and tenant_id = ? and list_key = ? and code = ? and active").params(c.companyId(), c.tenantId(), key, code).query(Long.class).single();
        if (n == 0) {
            throw ApiException.bad("\"" + code + "\" is not one of the choices in " + def(key).label().toLowerCase(Locale.ROOT) + ". Add it under the lists, or choose another");
        }
    }

    /** The name of a choice for showing, or the code itself if the choice has been removed. */
    public String name(String key, String code) {
        if (code == null) {
            return null;
        }
        RequestContext c = RequestContext.get();
        return jdbc.sql("select name from transport_list where company_id = ? and tenant_id = ? and list_key = ? and code = ?").params(c.companyId(), c.tenantId(), key, code)
                .query(String.class).optional().orElse(code);
    }

    /** Puts the usual choices in the company's list, once. */
    public void seed(String key) {
        RequestContext c = RequestContext.get();
        long have = jdbc.sql("select count(*) from transport_list where company_id = ? and tenant_id = ? and list_key = ?").params(c.companyId(), c.tenantId(), key).query(Long.class).single();
        if (have > 0) {
            return;
        }
        Def d = def(key);
        int order = 10;
        for (String[] p : d.defaults()) {
            jdbc.sql("insert ignore into transport_list (tenant_id, company_id, group_code, list_key, code, name, sort_order, active, created_at) values (?, ?, ?, ?, ?, ?, ?, true, utc_timestamp(6))")
                    .params(c.tenantId(), c.companyId(), d.group(), key, p[0], p[1], order).update();
            order += 10;
        }
    }
}
